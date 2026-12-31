'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CalendarClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { whenText } from '@/lib/compliance/alerts'

interface Item {
  id: string
  rule_code: string
  title: string | null
  due_date: string | null
  status: string
  daysLeft: number | null
  overdue: boolean
}

const pl = (iso: string) => iso.split('-').reverse().join('.')

/**
 * Panel klienta: „Obowiązki i terminy” – otwarte obowiązki firmy (np. z „Załóż ze mną firmę”) z dniami do terminu.
 * Pokazuje się tylko, gdy firma ma obowiązki z terminem w ciągu 30 dni albo po terminie.
 */
export function ObligationsCard({ companyId, canOpen }: { companyId: string; canOpen: boolean }) {
  const [items, setItems] = useState<Item[] | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`/api/obowiazki?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => alive && setItems(j?.items ?? []))
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [companyId])
  const soon = (items ?? []).filter(i => i.daysLeft !== null && i.daysLeft <= 30)
  if (!soon.length) return null
  // Same terminy cen transferowych: lista obowiązków z zakładania firmy ich nie pokazuje
  const other = soon.length > 0
  const late = soon.filter(i => i.overdue).length
  return (
    <section
      className={
        'rounded-lg border p-4 ' + (late ? 'border-red-300 bg-red-50/60 dark:bg-red-950/20' : 'border-amber-300/70')
      }
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          {late ? <AlertTriangle className="h-4 w-4 text-red-600" /> : <CalendarClock className="h-4 w-4" />}
          Obowiązki i terminy
          {late > 0 && <span className="text-sm font-normal text-red-700 dark:text-red-300">({late} po terminie)</span>}
        </p>
        {canOpen && other && (
          <Button size="sm" variant="outline" asChild>
            <Link href="/zaloz-firme">Otwórz obowiązki</Link>
          </Button>
        )}
      </div>
      <ul className="space-y-1 text-sm">
        {soon.slice(0, 8).map(i => (
          <li key={i.id} className="flex flex-wrap justify-between gap-x-3">
            <span>{i.title || i.rule_code}</span>
            <span className={i.overdue ? 'font-medium text-red-700 dark:text-red-300' : 'text-muted-foreground'}>
              {i.due_date && pl(i.due_date)} ·{' '}
              {i.status === 'reported' ? 'zgłoszone jako zrobione' : whenText(i.daysLeft!)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
