'use client'

import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SPREAD_LABEL, suggestSpread, type SpreadMode } from '@/lib/reports/cost-spread'

export function spreadText(mode: SpreadMode, months?: number | null) {
  if (mode === 'spread') return `Rozłożony na ${months ?? 12} mies.`
  return SPREAD_LABEL[mode]
}

/**
 * Wybór sposobu rozłożenia kosztu: domyślny (auto), jednorazowy, stały miesięczny albo rozłożony na N miesięcy.
 * autoLabel: opis, co oznacza „domyślnie” (np. „jak w kategorii: Stały miesięczny”).
 */
export function CostSpreadSelect({
  mode,
  months,
  autoLabel,
  disabled,
  onChange,
  compact,
}: {
  mode: SpreadMode | null
  months: number | null
  autoLabel: string
  disabled?: boolean
  compact?: boolean
  onChange: (mode: SpreadMode | null, months: number | null) => void
}) {
  const [n, setN] = useState(String(months ?? 12))
  useEffect(() => setN(String(months ?? 12)), [months])
  const commitMonths = () => {
    const v = Math.min(60, Math.max(1, Math.floor(Number(n)) || 12))
    setN(String(v))
    if (v !== months) onChange('spread', v)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={mode ?? 'auto'}
        disabled={disabled}
        onValueChange={v => {
          if (v === 'auto') onChange(null, null)
          else if (v === 'spread') onChange('spread', Math.min(60, Math.max(1, Number(n) || 12)))
          else onChange(v as SpreadMode, null)
        }}
      >
        <SelectTrigger className={compact ? 'h-8 w-[15rem] text-xs' : 'h-9 w-[16rem]'}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">Domyślnie ({autoLabel})</SelectItem>
          <SelectItem value="one_time">Jednorazowy</SelectItem>
          <SelectItem value="monthly">Stały miesięczny</SelectItem>
          <SelectItem value="spread">Rozłożony na N miesięcy</SelectItem>
        </SelectContent>
      </Select>
      {mode === 'spread' && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Input
            type="number"
            min={1}
            max={60}
            className={compact ? 'h-8 w-16 text-xs' : 'h-9 w-20'}
            value={n}
            disabled={disabled}
            onChange={e => setN(e.target.value)}
            onBlur={commitMonths}
            onKeyDown={e => e.key === 'Enter' && commitMonths()}
          />
          mies.
        </span>
      )}
    </div>
  )
}

/** Opis wartości domyślnej kategorii (z nazwy). */
export function categoryDefaultLabel(name: string) {
  const s = suggestSpread(name)
  return spreadText(s.mode, s.months).toLowerCase()
}
