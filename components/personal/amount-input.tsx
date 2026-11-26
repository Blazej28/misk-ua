'use client'

import { Input } from '@/components/ui/input'
import { fmtInput, unfmtInput } from '@/lib/personal/format'

/** Pole kwoty ze spacją co 3 cyfry także podczas pisania. `locked` = kwota pobrana z dokumentu (tylko do odczytu). */
export function AmountInput({ value, onChange, locked, className }: { value: string; onChange: (v: string) => void; locked?: boolean; className?: string }) {
  return (
    <Input
      inputMode="decimal"
      value={fmtInput(value)}
      readOnly={locked}
      onChange={e => onChange(unfmtInput(e.target.value))}
      placeholder="0,00"
      className={`text-right text-base tabular-nums ${locked ? 'cursor-not-allowed bg-muted/60 font-medium' : ''} ${className ?? ''}`}
      title={locked ? 'Kwota pobrana z wgranego dokumentu. Kliknij „Edytuj”, żeby ją zmienić.' : undefined}
    />
  )
}
