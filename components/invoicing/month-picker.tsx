'use client'

import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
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

/**
 * Wybór okresu: przełącznik „Miesiąc | Wszystkie” (podświetlona jest tylko opcja, która działa)
 * i strzałki z nazwą miesiąca, gdy wybrany jest miesiąc.
 */
export function MonthPicker({ value, onChange }: { value: MonthValue; onChange: (v: MonthValue) => void }) {
  const all = value === 'all'
  const seg = (on: boolean) =>
    cn(
      'h-7 rounded-md px-2.5 text-[13px] font-medium transition-colors',
      on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
    )
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label="Okres" className="flex items-center rounded-lg border border-border/70 bg-muted/60 p-0.5">
        <button type="button" role="radio" aria-checked={!all} className={seg(!all)} onClick={() => all && onChange(currentMonth())}>
          Miesiąc
        </button>
        <button type="button" role="radio" aria-checked={all} className={seg(all)} onClick={() => !all && onChange('all')}>
          Wszystkie
        </button>
      </div>
      {!all && (
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" className="h-8 w-8" onClick={() => onChange(shift(value, -1))} aria-label="Poprzedni miesiąc">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-[112px] text-center text-sm font-semibold capitalize">{label(value)}</div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => onChange(shift(value, 1))}
            disabled={value >= currentMonth()}
            aria-label="Następny miesiąc"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * Filtr włącz/wyłącz: wyłączony jest neutralny (bez koloru), włączony wypełniony z ptaszkiem.
 * Kolor oznacza więc zawsze „ten filtr teraz działa”.
 */
export function FilterToggle({
  value,
  onChange,
  children,
  title,
  tone = 'primary',
}: {
  value: boolean
  onChange: (v: boolean) => void
  children: React.ReactNode
  title?: string
  tone?: 'primary' | 'rose'
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={value ? 'default' : 'outline'}
      aria-pressed={value}
      title={title}
      className={cn('h-8 gap-1.5', value && tone === 'rose' && 'bg-rose-600 text-white hover:bg-rose-700')}
      onClick={() => onChange(!value)}
    >
      {value && <Check className="h-3.5 w-3.5" />}
      {children}
    </Button>
  )
}

/** Przełącznik „Niezapłacone”. */
export function UnpaidToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <FilterToggle value={value} onChange={onChange}>
      Niezapłacone
    </FilterToggle>
  )
}
