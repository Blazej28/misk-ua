'use client'

import { APP_LOCALE } from '@/lib/country'
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { todayInCountry } from '@/lib/today'

/** 'RRRR-MM' albo 'all' */
export type MonthValue = string

export const currentMonth = (): MonthValue => todayInCountry().slice(0, 7)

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
  const name = new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString(APP_LOCALE, { month: 'long', timeZone: 'UTC' })
  return `${name} ${y}`
}

/** Ostatnie 24 miesiące do listy w rozwijanym menu (od bieżącego wstecz). */
function recentMonths(n = 24): MonthValue[] {
  const out: MonthValue[] = []
  for (let i = 0; i < n; i++) out.push(shift(currentMonth(), -i))
  return out
}

/**
 * Wybór okresu w jednym kafelku: „‹ Grudzień 2026 ›”. Kliknięcie nazwy rozwija listę:
 * „Wszystkie miesiące” i ostatnie miesiące. Przy „Wszystkie miesiące” strzałki wracają do miesięcy.
 */
export function MonthPicker({ value, onChange }: { value: MonthValue; onChange: (v: MonthValue) => void }) {
  const all = value === 'all'
  const now = currentMonth()
  const arrow =
    'flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:pointer-events-none disabled:opacity-40'
  return (
    <div
      role="group"
      aria-label="Okres"
      className="flex items-center rounded-lg border border-border/70 bg-muted/60 p-0.5"
    >
      <button
        type="button"
        className={arrow}
        onClick={() => onChange(all ? now : shift(value, -1))}
        aria-label="Poprzedni miesiąc"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-7 min-w-[132px] items-center justify-center gap-1 rounded-md bg-card px-2.5 text-[13px] font-semibold capitalize shadow-sm"
            aria-label="Wybierz okres"
          >
            {label(value)}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="max-h-80 overflow-y-auto">
          <DropdownMenuItem onSelect={() => onChange('all')} className="font-medium">
            {all && <Check className="mr-1.5 h-3.5 w-3.5" />}
            Wszystkie miesiące
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {recentMonths().map(m => (
            <DropdownMenuItem key={m} onSelect={() => onChange(m)} className="capitalize">
              {m === value && <Check className="mr-1.5 h-3.5 w-3.5" />}
              {label(m)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        className={arrow}
        onClick={() => onChange(all ? now : shift(value, 1))}
        disabled={!all && value >= now}
        aria-label="Następny miesiąc"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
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
