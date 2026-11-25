'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Car, Layers, Store, Tags } from 'lucide-react'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CATEGORY_DOT_CLASS, selectableCategories, type CategoryRow } from './category-ui'

/** Wybór kategorii kosztu na fakturze zakupowej (z KSeF). */
export function InvoiceCategoryPicker({
  invoiceId,
  companyId,
  initial,
  onChange,
  kind = 'categories',
}: {
  invoiceId: string
  companyId: string
  initial: string | null
  onChange?: (categoryId: string | null) => void
  /** categories: kategoria kosztu (category_id); scopes: zakres prac (scope_id); stores: sklep (store_id); vehicles: auto (vehicle_id, moduł Pojazdy) */
  kind?: 'categories' | 'scopes' | 'stores' | 'vehicles'
}) {
  const isCat = kind === 'categories'
  const isVeh = kind === 'vehicles'
  const isStore = kind === 'stores'
  const field = isCat ? 'category_id' : isVeh ? 'vehicle_id' : isStore ? 'store_id' : 'scope_id'
  const noneLabel = isCat ? 'Bez kategorii' : isVeh ? 'Bez auta' : isStore ? 'Bez sklepu' : 'Bez zakresu'
  const label = isCat ? 'Kategoria kosztu' : isVeh ? 'Auto' : isStore ? 'Sklep' : 'Zakres'
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [value, setValue] = useState(initial ?? 'none')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let off = false
    const url = isVeh ? `/api/vehicles?company_id=${companyId}&archived=1` : `/api/invoicing/${kind}?company_id=${companyId}`
    fetch(url)
      .then(r => (r.ok ? r.json() : {}))
      .then((d: { vehicles?: unknown[]; categories?: CategoryRow[] }) => {
        if (off) return
        setLoaded(true)
        if (isVeh) {
          const vs = (d.vehicles ?? []) as { id: string; registration: string; make: string | null; model: string | null; archived_at: string | null }[]
          setCategories(
            vs.map((v, i) => ({ id: v.id, name: [v.registration, v.make, v.model].filter(Boolean).join(' '), color: 'slate', sort_order: i, archived: !!v.archived_at })),
          )
        } else setCategories(d.categories ?? [])
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId, kind, isVeh])

  const change = async (v: string) => {
    const prev = value
    setValue(v)
    try {
      const res = await fetch(`/api/ksef/inbox/${invoiceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: v === 'none' ? null : v }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Nie zapisano: ${label.toLowerCase()}`)
      toast.success(isCat ? 'Zapisano kategorię' : isVeh ? 'Przypisano do auta' : isStore ? 'Zapisano sklep' : 'Zapisano zakres')
      onChange?.(v === 'none' ? null : v)
    } catch (e) {
      setValue(prev)
      toast.error((e as Error).message)
    }
  }

  // Firma bez aut (albo bez listy sklepów): wybór nie jest potrzebny
  if ((isVeh || isStore) && (!loaded || categories.length === 0)) return null

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 print:hidden">
      <span className="flex items-center gap-2 text-sm font-medium">
        {isCat ? <Tags className="h-4 w-4 text-muted-foreground" /> : isVeh ? <Car className="h-4 w-4 text-muted-foreground" /> : isStore ? <Store className="h-4 w-4 text-muted-foreground" /> : <Layers className="h-4 w-4 text-muted-foreground" />}{' '}
        {label}
      </span>
      <Select value={value} onValueChange={change}>
        <SelectTrigger className="h-9 w-[16rem]">
          <SelectValue placeholder={noneLabel} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{noneLabel}</SelectItem>
          {selectableCategories(categories, value).map(c => (
            <SelectItem key={c.id} value={c.id}>
              <span className="flex items-center gap-2">
                <span className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT_CLASS[c.color] ?? CATEGORY_DOT_CLASS.slate}`} />
                {c.name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Link href={isCat ? '/settings/program#kategorie' : isVeh ? '/client/vehicles' : isStore ? '/settings/program#sklepy' : '/settings/program#zakresy'} className="text-xs text-primary hover:underline">
        {isCat ? 'Edytuj kategorie' : isVeh ? 'Pojazdy' : isStore ? 'Edytuj sklepy' : 'Edytuj zakresy'}
      </Link>
    </div>
  )
}
