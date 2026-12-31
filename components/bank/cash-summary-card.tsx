'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Banknote } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { CASH_LOCALE, CASH_T } from '@/lib/cash/cash-texts'

/** Mała karta „Gotówka w kasie” z saldem i linkiem do zakładki „Kasa”. Bez danych (brak tabeli, brak dostępu) – nic nie pokazuje. */
export function CashSummaryCard({ companyId }: { companyId: string }) {
  const [s, setS] = useState<{ balance: number; currency: string; lastDate: string | null; count: number } | null>(null)
  useEffect(() => {
    let alive = true
    setS(null)
    fetch(`/api/invoicing/cash?company_id=${encodeURIComponent(companyId)}&summary=1`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => alive && d && typeof d.balance === 'number' && setS(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [companyId])
  if (!s) return null
  const money = `${s.balance.toLocaleString(CASH_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${s.currency}`
  return (
    <Card className="w-full">
      <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
        <Banknote className="h-4 w-4 text-muted-foreground" />
        <div className="leading-tight">
          <div className="text-xs text-muted-foreground">{CASH_T.cardTitle}</div>
          <div className={`text-base font-semibold tabular-nums ${s.balance < 0 ? 'text-destructive' : ''}`}>
            {money}
          </div>
        </div>
        <Link
          href="/invoices/bank/kasa"
          className="ml-auto flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {CASH_T.cardOpen} <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        {s.balance < 0 && <div className="basis-full text-xs text-amber-700">{CASH_T.cardNegative}</div>}
      </CardContent>
    </Card>
  )
}
