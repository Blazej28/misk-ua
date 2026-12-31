'use client'

import { useEffect, useState } from 'react'
import { Loader2, Plane, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { overlaps, rangeLabel, type PlannedAbsence } from '@/lib/absences/core'
import { AT } from '@/lib/absences/texts'

/**
 * Panel kalendarza → sekcja „Planowane nieobecności”: kto i kiedy w wyświetlanym miesiącu, „Dodaj nieobecność”, kosz.
 * Plik identyczny w PL, SK i UA (teksty w lib/absences/texts.ts).
 */
export function AbsencesSection(p: {
  monthIso: string
  today: string
  absences: PlannedAbsence[]
  companyId: string | null
  onChanged: () => void
}) {
  const [adding, setAdding] = useState(false)
  const monthFrom = `${p.monthIso.slice(0, 7)}-01`
  const monthTo = `${p.monthIso.slice(0, 7)}-31`
  const list = p.absences.filter(a => overlaps(a, monthFrom, monthTo))

  const remove = async (a: PlannedAbsence) => {
    if (!p.companyId) return
    const r = await fetch(`/api/nieobecnosci?company_id=${encodeURIComponent(p.companyId)}&id=${a.id}`, {
      method: 'DELETE',
    }).catch(() => null)
    const j = await r?.json().catch(() => null)
    if (!r?.ok) return toast.error(j?.error || AT.errLoad)
    p.onChanged()
    toast(AT.deleted, {
      action: {
        label: AT.undo,
        onClick: async () => {
          await fetch('/api/nieobecnosci', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              a.userId
                ? { company_id: p.companyId, user_id: a.userId, from: a.from, to: a.to, note: a.note }
                : { company_id: p.companyId, person_name: a.personName, from: a.from, to: a.to, note: a.note },
            ),
          }).catch(() => null)
          p.onChanged()
        },
      },
    })
  }

  return (
    <section>
      <div className="mb-1.5 flex items-center gap-1">
        <Plane className="h-3.5 w-3.5 text-orange-700 dark:text-orange-400" />
        <h3 className="flex-1 text-sm font-medium">{AT.title}</h3>
        {p.companyId && (
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title={AT.add}
            aria-label={AT.add}
            onClick={() => setAdding(a => !a)}
          >
            <Plus className="h-4 w-4" />
          </Button>
        )}
      </div>
      {adding && p.companyId && (
        <AbsenceForm
          companyId={p.companyId}
          defaultFrom={p.monthIso.slice(0, 7) === p.today.slice(0, 7) ? p.today : monthFrom}
          onDone={saved => {
            setAdding(false)
            if (saved) p.onChanged()
          }}
        />
      )}
      {!list.length ? (
        <p className="text-xs text-muted-foreground">{AT.none}</p>
      ) : (
        <ul className="space-y-1">
          {list.map(a => {
            const now = a.from <= p.today && a.to >= p.today
            return (
              <li
                key={a.id}
                className={cn(
                  'group flex items-start gap-2 rounded-md border-l-2 border-orange-400 bg-orange-50/60 px-2 py-1 dark:bg-orange-950/20',
                  a.to < p.today && 'opacity-60',
                )}
              >
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium leading-tight">{a.personName}</span>
                  <span
                    className={cn('block text-[11px] text-muted-foreground', now && 'font-semibold text-orange-700')}
                  >
                    {rangeLabel(a.from, a.to)}
                    {a.source === 'miska'
                      ? ` · ${AT.sourceMiska}`
                      : a.source === 'whatsapp'
                        ? ` · ${AT.sourceWhatsapp}`
                        : ''}
                  </span>
                  {a.note && <span className="block truncate text-[11px] text-muted-foreground">{a.note}</span>}
                </div>
                {a.canDelete && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 opacity-60 hover:opacity-100"
                    title={AT.delete}
                    aria-label={AT.delete}
                    onClick={() => remove(a)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function AbsenceForm(p: { companyId: string; defaultFrom: string; onDone: (saved: boolean) => void }) {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([])
  const [me, setMe] = useState<string | null>(null)
  const [who, setWho] = useState<string>('me')
  const [name, setName] = useState('')
  const [from, setFrom] = useState(p.defaultFrom)
  const [to, setTo] = useState(p.defaultFrom)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const q = new URLSearchParams({ company_id: p.companyId, from: p.defaultFrom, to: p.defaultFrom, people: '1' })
    fetch(`/api/nieobecnosci?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (!j) return
        setPeople(j.people ?? [])
        setMe(j.me ?? null)
      })
      .catch(() => undefined)
  }, [p.companyId, p.defaultFrom])

  const save = async () => {
    setSaving(true)
    try {
      const base = { company_id: p.companyId, from, to: to || from, note }
      const body = who === 'me' ? base : who === 'other' ? { ...base, person_name: name } : { ...base, user_id: who }
      const r = await fetch('/api/nieobecnosci', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || AT.errLoad)
      toast.success(j?.reminded ? AT.saved : AT.savedNoReminder)
      p.onDone(true)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mb-3 space-y-2 rounded-lg border bg-card p-2">
      <label className="block text-[11px] font-medium text-muted-foreground">
        {AT.who}
        <select
          value={who}
          onChange={e => setWho(e.target.value)}
          className="mt-0.5 block h-8 w-full rounded-md border bg-background px-2 text-sm"
        >
          <option value="me">{AT.me}</option>
          {people
            .filter(x => x.id !== me)
            .map(x => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          <option value="other">{AT.otherPerson}</option>
        </select>
      </label>
      {who === 'other' && (
        <Input
          autoFocus
          value={name}
          maxLength={120}
          placeholder={AT.namePlaceholder}
          onChange={e => setName(e.target.value)}
          className="h-8 md:text-sm"
        />
      )}
      <div className="flex gap-2">
        <label className="min-w-0 flex-1 text-[11px] font-medium text-muted-foreground">
          {AT.from}
          <Input
            type="date"
            value={from}
            onChange={e => {
              setFrom(e.target.value)
              if (!to || to < e.target.value) setTo(e.target.value)
            }}
            className="mt-0.5 h-8 min-w-0 md:text-xs"
          />
        </label>
        <label className="min-w-0 flex-1 text-[11px] font-medium text-muted-foreground">
          {AT.to}
          <Input
            type="date"
            value={to}
            min={from}
            onChange={e => setTo(e.target.value)}
            className="mt-0.5 h-8 min-w-0 md:text-xs"
          />
        </label>
      </div>
      <Input
        value={note}
        maxLength={500}
        placeholder={AT.notePlaceholder}
        aria-label={AT.note}
        onChange={e => setNote(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && save()}
        className="h-8 md:text-sm"
      />
      <p className="text-[11px] leading-snug text-muted-foreground">{AT.hint}</p>
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" className="h-7" onClick={() => p.onDone(false)}>
          {AT.cancel}
        </Button>
        <Button
          size="sm"
          className="h-7"
          disabled={saving || !from || (who === 'other' && !name.trim())}
          onClick={save}
        >
          {saving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
          {AT.save}
        </Button>
      </div>
    </div>
  )
}
