'use client'

import { useEffect, useState } from 'react'
import { CalendarRange } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { CostSpreadSelect, spreadText } from './cost-spread-ui'
import type { CategoryRow } from './category-ui'
import { resolveSpread, type SpreadMode } from '@/lib/reports/cost-spread'

/**
 * Sposób rozłożenia kosztu faktury zakupowej w zestawieniu kosztów ogólnych
 * (np. polisa roczna na 12 miesięcy od początku ochrony). Domyślnie jak w kategorii.
 */
export function InvoiceCostSpreadPicker({
  invoiceId,
  companyId,
  categoryId,
  split,
  initial,
}: {
  invoiceId: string
  companyId: string
  categoryId: string | null
  split?: boolean
  initial: {
    cost_spread?: string | null
    spread_months?: number | null
    spread_start?: string | null
    issue_date?: string | null
  }
}) {
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [mode, setMode] = useState<SpreadMode | null>(
    initial.cost_spread === 'one_time' || initial.cost_spread === 'monthly' || initial.cost_spread === 'spread'
      ? initial.cost_spread
      : null,
  )
  const [months, setMonths] = useState<number | null>(initial.spread_months ?? null)
  const [start, setStart] = useState(initial.spread_start ?? '')

  useEffect(() => {
    let off = false
    fetch(`/api/invoicing/categories?company_id=${companyId}`)
      .then(r => (r.ok ? r.json() : { categories: [] }))
      .then(d => !off && setCategories(d.categories ?? []))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId])

  const cat = categories.find(c => c.id === categoryId)
  const auto = resolveSpread(null, { mode: cat?.cost_spread, months: cat?.spread_months, name: cat?.name })
  const autoLabel = split
    ? 'jak w kategoriach pozycji'
    : `jak w kategorii: ${spreadText(auto.mode, auto.months).toLowerCase()}`

  const save = async (patch: Record<string, unknown>, ok: string) => {
    const res = await fetch(`/api/ksef/inbox/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie zapisano')
    toast.success(ok)
  }

  const change = async (m: SpreadMode | null, n: number | null) => {
    const prev = { mode, months }
    setMode(m)
    setMonths(n)
    try {
      await save({ cost_spread: m, spread_months: n }, 'Zapisano sposób rozłożenia kosztu')
    } catch (e) {
      setMode(prev.mode)
      setMonths(prev.months)
      toast.error((e as Error).message)
    }
  }

  const changeStart = async (v: string) => {
    if (v === (initial.spread_start ?? '') && v === start) return
    setStart(v)
    try {
      await save({ spread_start: v || null }, 'Zapisano początek okresu')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const effective = mode ?? (split ? null : auto.mode)

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 print:hidden">
      <span className="flex items-center gap-2 text-sm font-medium">
        <CalendarRange className="h-4 w-4 text-muted-foreground" /> Rozłożenie kosztu
      </span>
      <CostSpreadSelect mode={mode} months={months} autoLabel={autoLabel} onChange={change} />
      {effective === 'spread' && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          od
          <Input
            type="date"
            className="h-9 w-[10rem]"
            value={start || initial.issue_date || ''}
            onChange={e => changeStart(e.target.value)}
          />
        </label>
      )}
      <span className="basis-full text-xs text-muted-foreground">
        Liczy się w zestawieniu kosztów ogólnych w panelu klienta, np. polisa roczna: rozłożona na 12 miesięcy od
        początku ochrony.
      </span>
    </div>
  )
}
