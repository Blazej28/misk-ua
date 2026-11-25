'use client'

import { SearchableSelect } from '@/components/ui/searchable-select'

export interface CatalogPickerProduct {
  id: string
  name: string
  unit: string
  net_price: number | string
  currency?: string
  category?: string | null
  description?: string | null
}

const price = (p: CatalogPickerProduct) =>
  `${Number(p.net_price).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${p.currency && p.currency !== 'PLN' ? p.currency : 'zł'}/${p.unit}`

/**
 * Wybór pozycji z cennika z wyszukiwaniem po dowolnym fragmencie nazwy, kategorii lub opisu
 * (jak przy projektach). Po wyborze pole wraca do napisu zachęty.
 */
export function CatalogPicker({
  products,
  onPick,
  placeholder = 'z cennika',
  className = 'h-6 w-auto border-0 px-1 text-xs text-primary shadow-none',
}: {
  products: CatalogPickerProduct[]
  onPick: (product: CatalogPickerProduct) => void
  placeholder?: string
  className?: string
}) {
  const sorted = [...products].sort(
    (a, b) => (a.category ?? '').localeCompare(b.category ?? '', 'pl') || a.name.localeCompare(b.name, 'pl'),
  )
  return (
    <SearchableSelect
      options={sorted.map(p => ({
        value: p.id,
        label: `${p.category ? `${p.category} · ` : ''}${p.name} — ${price(p)}`,
        keywords: p.description ?? undefined,
      }))}
      value=""
      placeholder={placeholder}
      searchPlaceholder="Szukaj usługi, np. fragment nazwy…"
      emptyText="Brak takiej pozycji w cenniku"
      aria-label="Pozycja z cennika"
      className={className}
      contentClassName="w-[min(28rem,calc(100vw-2rem))]"
      onChange={v => {
        const p = products.find(x => x.id === v)
        if (p) onPick(p)
      }}
    />
  )
}
