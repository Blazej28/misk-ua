'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { RefundPerson } from '@/lib/invoicing/refunds-core'

/**
 * Lista „Komu zwrócić” (osoby z zespołu, pracownicy z Kadr i osoby dodane przy zwrotach),
 * wczytana raz na firmę. Po „+ Dodaj pracownika” lista odświeża się we wszystkich wierszach.
 */
const cache = new Map<string, Promise<RefundPerson[]>>()
const listeners = new Map<string, Set<(list: RefundPerson[]) => void>>()
/** Firma, do której należy dana lista (żeby wybór mógł dodać osobę bez dodatkowego parametru). */
const companyOfList = new WeakMap<RefundPerson[], string>()

function loadPeople(companyId: string): Promise<RefundPerson[]> {
  let p = cache.get(companyId)
  if (!p) {
    p = fetch(`/api/ksef/refunds?companyId=${encodeURIComponent(companyId)}&people=1`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { people: [] }))
      .then(j => {
        const list = (j.people ?? []) as RefundPerson[]
        companyOfList.set(list, companyId)
        return list
      })
      .catch(() => [] as RefundPerson[])
    cache.set(companyId, p)
    p.then(list => {
      if (!list.length) cache.delete(companyId)
    })
  }
  return p
}

function publish(companyId: string, list: RefundPerson[]) {
  companyOfList.set(list, companyId)
  cache.set(companyId, Promise.resolve(list))
  listeners.get(companyId)?.forEach(fn => fn(list))
}

export function useRefundPeople(companyId: string | null | undefined, enabled = true) {
  const [people, setPeople] = useState<RefundPerson[]>([])
  useEffect(() => {
    if (!companyId || !enabled) return
    let live = true
    const set = (list: RefundPerson[]) => live && setPeople(list)
    let subs = listeners.get(companyId)
    if (!subs) listeners.set(companyId, (subs = new Set()))
    subs.add(set)
    loadPeople(companyId).then(set)
    return () => {
      live = false
      subs!.delete(set)
    }
  }, [companyId, enabled])
  return people
}

/** Dodaje osobę (pracownika do Kadr albo – bez dostępu do Kadr – osobę tylko do zwrotów). */
async function addPerson(companyId: string, name: string): Promise<RefundPerson | null> {
  const res = await fetch('/api/ksef/refunds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId, action: 'add_person', name }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.person) {
    toast.error(j.error || 'Nie udało się dodać osoby')
    return null
  }
  const person = j.person as RefundPerson
  const current = await loadPeople(companyId)
  const next = [...current.filter(p => p.key !== person.key), person].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  publish(companyId, next)
  toast.success(person.source === 'hr' ? 'Dodano pracownika – jest też w Kadrach' : 'Dodano osobę do listy zwrotów')
  return person
}

const fold = (s: string) => s.toLocaleLowerCase('pl').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

const GROUPS: { source: RefundPerson['source']; label: string }[] = [
  { source: 'team', label: 'Zespół w aplikacji' },
  { source: 'hr', label: 'Pracownicy (Kadry)' },
  { source: 'other', label: 'Inne osoby' },
]

/**
 * Wybór, komu zwrócić za dokument: lista z wyszukiwaniem i „+ Dodaj pracownika” na końcu.
 * Pusta wartość = osoba, która przesłała dokument (domniemany płacący).
 */
export function RefundPersonSelect({
  people,
  value,
  submittedBy,
  onChange,
  className,
  disabled,
  companyId,
  placeholder,
}: {
  people: RefundPerson[]
  value: string | null | undefined
  submittedBy?: string | null
  onChange: (key: string | null) => void
  className?: string
  disabled?: boolean
  companyId?: string | null
  /** Napis, gdy nikogo nie wybrano (domyślnie „Komu zwrócić? – wybierz”) */
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [saving, setSaving] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLInputElement>(null)
  const company = companyId || companyOfList.get(people) || null

  const sender = submittedBy ? (people.find(p => p.key === `u:${submittedBy}`)?.name ?? 'osoba, która przesłała') : null
  const current = value ? people.find(p => p.key === value) : null
  const label = value
    ? (current?.name ?? 'Osoba spoza listy')
    : sender
      ? `${sender} (przesłał/a)`
      : (placeholder ?? 'Komu zwrócić? – wybierz')

  const filtered = useMemo(() => {
    const q = fold(query.trim())
    return q ? people.filter(p => fold(p.name).includes(q)) : people
  }, [people, query])

  useEffect(() => {
    if (!open) {
      setQuery('')
      setAdding(false)
      setNewName('')
    }
  }, [open])
  useEffect(() => {
    if (adding) addRef.current?.focus()
  }, [adding])

  const pick = (key: string | null) => {
    setOpen(false)
    if ((key ?? null) !== (value ?? null)) onChange(key)
  }

  const startAdd = () => {
    setNewName(query.trim())
    setAdding(true)
  }

  const saveNew = async () => {
    const name = newName.trim().replace(/\s+/g, ' ')
    if (!company) return
    if (name.split(' ').length < 2) {
      toast.error('Wpisz imię i nazwisko')
      return
    }
    setSaving(true)
    const person = await addPerson(company, name)
    setSaving(false)
    if (person) pick(person.key)
  }

  const item = (key: string | null, text: string, selected: boolean) => (
    <button
      key={key ?? '-'}
      type="button"
      role="option"
      aria-selected={selected}
      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent focus:bg-accent focus:outline-none"
      onClick={() => pick(key)}
    >
      <Check className={`h-3.5 w-3.5 shrink-0 ${selected ? 'opacity-100' : 'opacity-0'}`} />
      <span className="truncate">{text}</span>
    </button>
  )

  return (
    <Popover open={open} onOpenChange={o => !disabled && setOpen(o)} modal={false}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Komu zwrócić"
          title="Komu zwrócić za ten zakup. Domyślnie osoba, która przesłała dokument."
          disabled={disabled}
          onClick={e => e.stopPropagation()}
          className={
            (className ??
              'h-7 max-w-[11rem] rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground') +
            ' inline-flex items-center justify-between gap-1 text-left disabled:opacity-60'
          }
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-64 p-0"
        onClick={e => e.stopPropagation()}
        onOpenAutoFocus={e => {
          e.preventDefault()
          searchRef.current?.focus()
        }}
      >
        <div className="flex items-center gap-1.5 border-b px-2">
          <Search className="h-3.5 w-3.5 shrink-0 opacity-50" />
          <input
            ref={searchRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (filtered.length === 1) pick(filtered[0].key)
                else if (!filtered.length && query.trim()) startAdd()
              }
            }}
            placeholder="Szukaj osoby…"
            aria-label="Szukaj osoby"
            className="h-8 w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div role="listbox" className="max-h-64 overflow-y-auto p-1">
          {!query.trim() &&
            item(null, sender ? `${sender} (przesłał/a)` : 'Nie wybrano – osoba, która przesłała', !value)}
          {value && !current && item(value, 'Osoba spoza listy', true)}
          {GROUPS.map(g => {
            const list = filtered.filter(p => p.source === g.source)
            if (!list.length) return null
            return (
              <div key={g.source} className="pt-1">
                <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {g.label}
                </div>
                {list.map(p => item(p.key, p.name, p.key === value))}
              </div>
            )
          })}
          {!filtered.length && (
            <p className="px-2 py-2 text-xs text-muted-foreground">
              {people.length ? 'Nikt nie pasuje do wyszukiwania' : 'Brak osób – dodaj pracownika poniżej'}
            </p>
          )}
        </div>
        {company && (
          <div className="border-t p-1">
            {adding ? (
              <div className="space-y-1.5 p-1">
                <input
                  ref={addRef}
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void saveNew()
                    } else if (e.key === 'Escape') {
                      e.stopPropagation()
                      setAdding(false)
                    }
                  }}
                  placeholder="Imię i nazwisko"
                  aria-label="Imię i nazwisko"
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-xs hover:bg-accent"
                    onClick={() => setAdding(false)}
                    disabled={saving}
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                    onClick={() => void saveNew()}
                    disabled={saving || !newName.trim()}
                  >
                    {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                    Dodaj i wybierz
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent"
                onClick={startAdd}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Dodaj pracownika</span>
                {query.trim() && <span className="truncate font-normal text-muted-foreground">„{query.trim()}”</span>}
              </button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
