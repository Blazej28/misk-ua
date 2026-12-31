'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { APP_LOCALE } from '@/lib/country'
import { Button } from '@/components/ui/button'

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
}

/** Pierwszy i ostatni dzień miesiąca RRRR-MM. */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`]
}

export const monthLabel = (month: string) =>
  new Date(`${month}-15T12:00:00`).toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric' })

/** Wybór miesiąca strzałkami (moduły branżowe z danymi miesięcznymi). */
export function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" aria-label="Poprzedni miesiąc" onClick={() => onChange(shiftMonth(month, -1))}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="min-w-36 text-center font-medium">{monthLabel(month)}</span>
      <Button variant="ghost" aria-label="Następny miesiąc" onClick={() => onChange(shiftMonth(month, 1))}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  )
}
