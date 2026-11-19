'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** 'RRRR-MM' albo 'all' */
export type MonthValue = string

export const currentMonth = (): MonthValue => new Date().toISOString().slice(0, 7)

/** Zakres dat (od–do) dla miesiąca; dla 'all' puste. */
export function monthRange(m: MonthValue): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}$/.test(m)) return null
  const [y, mm] = m.split('-').map(Number)
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate()
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` }
}

function shift(m: MonthValue, d: number): MonthValue {
  const [y, mm] = (m === 'all' ? currentMonth() : m).split('-').map(Number)
  const dt = new Date(Date.UTC(y, mm - 1 + d, 1))
  return dt.toISOString().slice(0, 7)
}

const label = (m: MonthValue) => {
  if (m === 'all') return 'Wszystkie miesiące'
  const [y, mm] = m.split('-').map(Number)
  const name = new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString('pl-PL', { month: 'long', timeZone: 'UTC' })
  return `${name} ${y}`
}

/** Wybór miesiąca ze strzałkami i opcją „wszystkie”. */
export function MonthPicker({ value, onChange }: { value: MonthValue; onChange: (v: MonthValue) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => onChange(shift(value, -1))} aria-label="Poprzedni miesiąc">
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <div className="min-w-[150px] rounded-md border bg-background px-3 py-1.5 text-center text-sm font-medium capitalize">
        {label(value)}
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-9 w-9"
        onClick={() => onChange(shift(value, 1))}
        disabled={value !== 'all' && value >= currentMonth()}
        aria-label="Następny miesiąc"
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant={value === 'all' ? 'secondary' : 'ghost'}
        size="sm"
        onClick={() => onChange(value === 'all' ? currentMonth() : 'all')}
      >
        {value === 'all' ? 'Bieżący miesiąc' : 'Wszystkie'}
      </Button>
    </div>
  )
}

/** Przełącznik „Pokaż niezapłacone”. */
export function UnpaidToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Button type="button" variant={value ? 'default' : 'outline'} size="sm" className="h-9" onClick={() => onChange(!value)}>
      {value ? 'Pokazuję niezapłacone' : 'Pokaż niezapłacone'}
    </Button>
  )
}
