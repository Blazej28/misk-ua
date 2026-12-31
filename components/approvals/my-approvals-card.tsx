'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { GitBranch } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

interface Item {
  target: 'ksef' | 'sale'
  id: string
  number: string | null
  counterparty: string | null
  gross: number
  currency: string
  issue_date: string | null
  path_name: string
  step_name: string
  step: number
  steps: number
  mine: boolean
}

/** Kafelek „Czekają na Twoją akceptację” nad listą faktur (zakupy albo sprzedaż). Pusty = nic. */
export function MyApprovalsCard({ companyId, kind }: { companyId: string; kind: 'ksef' | 'sale' }) {
  const [items, setItems] = useState<Item[]>([])
  useEffect(() => {
    let alive = true
    fetch(`/api/approvals/mine?company_id=${companyId}`)
      .then(r => (r.ok ? r.json() : { items: [] }))
      .then(j => alive && setItems((j.items ?? []).filter((i: Item) => i.target === kind)))
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [companyId, kind])
  if (!items.length) return null
  const mine = items.filter(i => i.mine)
  return (
    <Card className="mb-4 border-amber-300 dark:border-amber-500/40">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <GitBranch className="h-4 w-4" />
          {mine.length ? `Czekają na Twoją akceptację (${mine.length})` : `W akceptacji (${items.length})`}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm">
          {items.slice(0, 15).map(i => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <Link
                href={i.target === 'ksef' ? `/ksef/${i.id}` : `/invoices/sales/${i.id}`}
                className="min-w-0 font-medium text-primary hover:underline"
              >
                {i.number ?? 'bez numeru'}{' '}
                <span className="font-normal text-muted-foreground">· {i.counterparty ?? ''}</span>
              </Link>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {i.gross.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} {i.currency}
                <Badge variant="outline" className="font-normal">
                  {i.step_name}
                  {i.steps > 1 ? ` ${i.step + 1}/${i.steps}` : ''}
                </Badge>
                {!i.mine && <span>(nie Twój etap)</span>}
              </span>
            </li>
          ))}
        </ul>
        {items.length > 15 && <p className="mt-1 text-xs text-muted-foreground">i {items.length - 15} więcej…</p>}
      </CardContent>
    </Card>
  )
}
