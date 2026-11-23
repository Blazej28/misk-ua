'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Layers, Tags } from 'lucide-react'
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
  /** categories: kategoria kosztu (category_id); scopes: zakres prac (scope_id) */
  kind?: 'categories' | 'scopes'
}) {
  const isCat = kind === 'categories'
  const field = isCat ? 'category_id' : 'scope_id'
  const noneLabel = isCat ? 'Bez kategorii' : 'Bez zakresu'
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [value, setValue] = useState(initial ?? 'none')

  useEffect(() => {
    let off = false
    fetch(`/api/invoicing/${kind}?company_id=${companyId}`)
      .then(r => (r.ok ? r.json() : { categories: [] }))
      .then(d => {
        if (!off) setCategories(d.categories ?? [])
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId, kind])

  const change = async (v: string) => {
    const prev = value
    setValue(v)
    try {
      const res = await fetch(`/api/ksef/inbox/${invoiceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: v === 'none' ? null : v }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || (isCat ? 'Nie zapisano kategorii' : 'Nie zapisano zakresu'))
      toast.success(isCat ? 'Zapisano kategorię' : 'Zapisano zakres')
      onChange?.(v === 'none' ? null : v)
    } catch (e) {
      setValue(prev)
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 print:hidden">
      <span className="flex items-center gap-2 text-sm font-medium">
        {isCat ? <Tags className="h-4 w-4 text-muted-foreground" /> : <Layers className="h-4 w-4 text-muted-foreground" />}{' '}
        {isCat ? 'Kategoria kosztu' : 'Zakres'}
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
      <Link href={isCat ? '/settings/program#kategorie' : '/settings/program#zakresy'} className="text-xs text-primary hover:underline">
        {isCat ? 'Edytuj kategorie' : 'Edytuj zakresy'}
      </Link>
    </div>
  )
}
