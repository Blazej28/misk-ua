'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Tags } from 'lucide-react'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CATEGORY_DOT_CLASS, selectableCategories, type CategoryRow } from './category-ui'

/** Wybór kategorii kosztu na fakturze zakupowej (z KSeF). */
export function InvoiceCategoryPicker({
  invoiceId,
  companyId,
  initial,
  onChange,
}: {
  invoiceId: string
  companyId: string
  initial: string | null
  onChange?: (categoryId: string | null) => void
}) {
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [value, setValue] = useState(initial ?? 'none')

  useEffect(() => {
    let off = false
    fetch(`/api/invoicing/categories?company_id=${companyId}`)
      .then(r => (r.ok ? r.json() : { categories: [] }))
      .then(d => {
        if (!off) setCategories(d.categories ?? [])
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId])

  const change = async (v: string) => {
    const prev = value
    setValue(v)
    try {
      const res = await fetch(`/api/ksef/inbox/${invoiceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_id: v === 'none' ? null : v }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie zapisano kategorii')
      toast.success('Zapisano kategorię')
      onChange?.(v === 'none' ? null : v)
    } catch (e) {
      setValue(prev)
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 print:hidden">
      <span className="flex items-center gap-2 text-sm font-medium">
        <Tags className="h-4 w-4 text-muted-foreground" /> Kategoria kosztu
      </span>
      <Select value={value} onValueChange={change}>
        <SelectTrigger className="h-9 w-[16rem]">
          <SelectValue placeholder="Bez kategorii" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Bez kategorii</SelectItem>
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
      <Link href="/settings/program#kategorie" className="text-xs text-primary hover:underline">
        Edytuj kategorie
      </Link>
    </div>
  )
}
