'use client'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CATEGORY_DOT_CLASS, selectableCategories, type CategoryRow } from './category-ui'

/** Mała lista rozwijana dla słownika firmy (kategorie, zakresy): aktywne pozycje + „bez”. */
export function DictSelect({
  items,
  value,
  onChange,
  noneLabel,
  disabled,
  className = 'h-8 w-[10rem] text-xs',
}: {
  items: CategoryRow[]
  value: string | null | undefined
  onChange: (id: string | null) => void
  noneLabel: string
  disabled?: boolean
  className?: string
}) {
  return (
    <Select value={value ?? 'none'} onValueChange={v => onChange(v === 'none' ? null : v)} disabled={disabled}>
      <SelectTrigger className={className} aria-label={noneLabel}>
        <SelectValue placeholder={noneLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">
          <span className="text-muted-foreground">{noneLabel}</span>
        </SelectItem>
        {selectableCategories(items, value).map(c => (
          <SelectItem key={c.id} value={c.id}>
            <span className="flex items-center gap-2">
              <span className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT_CLASS[c.color] ?? CATEGORY_DOT_CLASS.slate}`} />
              {c.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
