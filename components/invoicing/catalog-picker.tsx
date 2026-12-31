'use client'

import { APP_LOCALE } from '@/lib/country'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { inDepartment, type ProductDepartment } from '@/lib/invoicing/product-departments'
import { DepartmentChips, useRememberedDepartment } from './product-departments'

export interface CatalogPickerProduct {
  id: string
  name: string
  unit: string
  net_price: number | string
  currency?: string
  category?: string | null
  description?: string | null
  department_id?: string | null
}

const price = (p: CatalogPickerProduct) =>
  `${Number(p.net_price).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${p.currency && p.currency !== 'UAH' ? p.currency : 'грн'}/${p.unit}`

/**
 * Wybór pozycji z cennika z wyszukiwaniem po dowolnym fragmencie nazwy, kategorii lub opisu
 * (jak przy projektach). Po wyborze pole wraca do napisu zachęty.
 * Gdy firma ma działy cennika, nad listą jest filtr działów (zapamiętuje ostatni wybór).
 */
export function CatalogPicker({
  products,
  onPick,
  placeholder = 'z cennika',
  className = 'h-6 w-auto border-0 px-1 text-xs text-primary shadow-none',
  departments = [],
}: {
  products: CatalogPickerProduct[]
  onPick: (product: CatalogPickerProduct) => void
  placeholder?: string
  className?: string
  departments?: ProductDepartment[]
}) {
  const [department, setDepartment] = useRememberedDepartment(departments)
  const sorted = [...inDepartment(products, departments, department)].sort(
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
      header={
        departments.length ? (
          <DepartmentChips
            className="border-b px-2 py-2"
            departments={departments}
            products={products}
            value={department}
            onChange={setDepartment}
          />
        ) : undefined
      }
      onChange={v => {
        const p = products.find(x => x.id === v)
        if (p) onPick(p)
      }}
    />
  )
}
