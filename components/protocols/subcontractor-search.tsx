'use client'

import { useEffect, useRef, useState } from 'react'
import { Building2, Loader2, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/http/client'
import type { SubcontractorCandidate } from '@/app/api/invoicing/writer-offers/candidates/route'

const SOURCE_LABEL: Record<SubcontractorCandidate['source'], string> = {
  own: 'Twoja firma w MiSK',
  offer: 'wcześniejsza prośba',
  contractor: 'z listy kontrahentów',
  supplier: 'z faktur zakupu',
}

/** „Firma podwykonawcy”: podpowiedzi z Twoich firm, kontrahentów, faktur zakupu i wcześniejszych próśb (nazwa albo NIP). */
export function SubcontractorSearch({
  companyId,
  onPick,
}: {
  companyId: string
  onPick: (c: SubcontractorCandidate) => void
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<SubcontractorCandidate[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let cancel = false
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const p = new URLSearchParams({ company_id: companyId })
        if (q.trim()) p.set('q', q.trim())
        const r = await api<{ candidates: SubcontractorCandidate[] }>(`/api/invoicing/writer-offers/candidates?${p}`)
        if (!cancel) {
          setItems(r.candidates)
          setActive(0)
        }
      } catch {
        if (!cancel) setItems([])
      } finally {
        if (!cancel) setLoading(false)
      }
    }, 200)
    return () => {
      cancel = true
      clearTimeout(t)
    }
  }, [q, open, companyId])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const pick = (c: SubcontractorCandidate) => {
    onPick(c)
    setQ('')
    setOpen(false)
  }

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-9"
        placeholder="Wpisz nazwę albo NIP – kliknij, żeby wypełnić"
        value={q}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={e => {
          if (!open || !items.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive(a => Math.min(a + 1, items.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive(a => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(items[active])
          } else if (e.key === 'Escape') setOpen(false)
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
      />
      {open && (
        <div className="absolute z-50 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          {loading && !items.length ? (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Szukam…
            </div>
          ) : !items.length ? (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              Nic nie znaleziono. Wpisz dane podwykonawcy poniżej.
            </div>
          ) : (
            items.map((c, i) => (
              <button
                type="button"
                key={`${c.source}-${c.nip ?? c.name}`}
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(c)}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full flex-col items-start rounded-sm px-3 py-2 text-left text-sm ${i === active ? 'bg-accent text-accent-foreground' : 'hover:bg-hover'}`}
              >
                <span className="flex w-full items-center gap-1.5 truncate font-medium">
                  {c.source === 'own' && <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  {c.name}
                </span>
                <span className="text-xs text-muted-foreground">
                  {[c.nip ? `ЄДРПОУ/РНОКПП ${c.nip}` : null, c.email, SOURCE_LABEL[c.source]]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
