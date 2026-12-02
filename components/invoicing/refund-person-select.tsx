'use client'

import { useEffect, useState } from 'react'
import type { RefundPerson } from '@/lib/invoicing/refunds-core'

/** Lista „Komu zwrócić” (osoby z zespołu + pracownicy z Kadr), wczytana raz na firmę. */
const cache = new Map<string, Promise<RefundPerson[]>>()
export function useRefundPeople(companyId: string | null | undefined, enabled = true) {
  const [people, setPeople] = useState<RefundPerson[]>([])
  useEffect(() => {
    if (!companyId || !enabled) return
    let p = cache.get(companyId)
    if (!p) {
      p = fetch(`/api/ksef/refunds?companyId=${encodeURIComponent(companyId)}&people=1`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : { people: [] }))
        .then(j => (j.people ?? []) as RefundPerson[])
        .catch(() => [])
      cache.set(companyId, p)
      p.then(list => {
        if (!list.length) cache.delete(companyId)
      })
    }
    let live = true
    p.then(list => live && setPeople(list))
    return () => {
      live = false
    }
  }, [companyId, enabled])
  return people
}

/**
 * Wybór, komu zwrócić za dokument. Pusta wartość = osoba, która przesłała dokument (domniemany płacący).
 */
export function RefundPersonSelect({
  people,
  value,
  submittedBy,
  onChange,
  className,
  disabled,
}: {
  people: RefundPerson[]
  value: string | null | undefined
  submittedBy?: string | null
  onChange: (key: string | null) => void
  className?: string
  disabled?: boolean
}) {
  const sender = submittedBy ? people.find(p => p.key === `u:${submittedBy}`)?.name ?? 'osoba, która przesłała' : null
  const known = !value || people.some(p => p.key === value)
  const team = people.filter(p => p.source === 'team')
  const hr = people.filter(p => p.source === 'hr')
  return (
    <select
      aria-label="Komu zwrócić"
      title="Komu zwrócić za ten zakup. Domyślnie osoba, która przesłała dokument."
      className={className ?? 'h-7 max-w-[11rem] rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground'}
      value={value ?? ''}
      disabled={disabled}
      onClick={e => e.stopPropagation()}
      onChange={e => onChange(e.target.value || null)}
    >
      <option value="">{sender ? `${sender} (przesłał/a)` : 'Komu zwrócić? – wybierz'}</option>
      {!known && <option value={value!}>Osoba spoza listy</option>}
      {team.length > 0 && (
        <optgroup label="Zespół w aplikacji">
          {team.map(p => (
            <option key={p.key} value={p.key}>
              {p.name}
            </option>
          ))}
        </optgroup>
      )}
      {hr.length > 0 && (
        <optgroup label="Pracownicy (Kadry)">
          {hr.map(p => (
            <option key={p.key} value={p.key}>
              {p.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}
