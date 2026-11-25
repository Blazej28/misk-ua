'use client'

import { SearchableSelect, type SearchableOption } from '@/components/ui/searchable-select'
import { cn } from '@/lib/utils'
import { sortByName } from '@/lib/search-text'
import { CATEGORY_DOT_CLASS, selectableCategories, type CategoryRow } from './category-ui'

export function categoryDot(color: string) {
  return <span className={cn('h-2 w-2 shrink-0 rounded-full', CATEGORY_DOT_CLASS[color] ?? CATEGORY_DOT_CLASS.slate)} />
}

/** Opcje słownika firmy dla SearchableSelect: kolorowa kropka + nazwa, alfabetycznie. */
export function dictOptions(items: CategoryRow[], current?: string | null, showArchived = false): SearchableOption[] {
  return sortByName(showArchived ? items : selectableCategories(items, current)).map(c => ({
    value: c.id,
    label: showArchived && c.archived ? `${c.name} (archiwum)` : c.name,
    icon: categoryDot(c.color),
  }))
}

/**
 * Lista wyboru dla słownika firmy (kategorie, zakresy, sklepy): aktywne pozycje + „bez”,
 * z wyszukiwaniem po dowolnym fragmencie nazwy (jak przy projektach).
 */
export function DictSelect({
  items,
  value,
  onChange,
  noneLabel,
  disabled,
  className = 'h-8 w-[10rem] text-xs',
  searchPlaceholder,
}: {
  items: CategoryRow[]
  value: string | null | undefined
  onChange: (id: string | null) => void
  noneLabel: string
  disabled?: boolean
  className?: string
  searchPlaceholder?: string
}) {
  const options: SearchableOption[] = [{ value: 'none', label: noneLabel, muted: true }, ...dictOptions(items, value)]
  return (
    <SearchableSelect
      options={options}
      value={value ?? 'none'}
      onChange={v => {
        const next = v === 'none' ? null : v
        if (next !== (value ?? null)) onChange(next)
      }}
      placeholder={noneLabel}
      searchPlaceholder={searchPlaceholder ?? 'Szukaj…'}
      disabled={disabled}
      className={className}
      aria-label={noneLabel}
    />
  )
}
