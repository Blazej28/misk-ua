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
    <Card>
      <CardContent className="flex flex-wrap items-center gap-3 p-4">
        <Banknote className="h-5 w-5 text-muted-foreground" />
        <div>
          <div className="text-sm text-muted-foreground">{CASH_T.cardTitle}</div>
          <div className={`text-xl font-semibold tabular-nums ${s.balance < 0 ? 'text-destructive' : ''}`}>{money}</div>
        </div>
        <Link href="/invoices/bank/kasa" className="ml-auto flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          {CASH_T.cardOpen} <ArrowRight className="h-4 w-4" />
        </Link>
      </CardContent>
    </Card>
  )
}
