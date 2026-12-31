'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, HandCoins } from 'lucide-react'
import { TileState } from '@/components/client/tile-state'
import { SALES_OVERDUE_HREF, SALES_UNPAID_HREF } from '@/lib/client/today'
import { sharedGet } from '@/lib/client/shared-get'
import { APP_LOCALE } from '@/lib/country'
import { summarizeReceivables, type ReceivableRow, type ReceivablesSummary } from '@/lib/client/receivables'

const money = (v: number) => (Number(v) || 0).toLocaleString(APP_LOCALE, { style: 'currency', currency: 'UAH' })
const plDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE)
const fakturWord = (n: number) =>
  n === 1 ? 'faktura' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'faktury' : 'faktur'

const ROW =
  'group flex w-full items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50'

/**
 * Kafel „Należności od klientów” w karcie „Co trzeba zrobić” na Panelu klienta (obok „Faktury do zapłaty”): ile klienci
 * mają jeszcze zapłacić za faktury sprzedaży, także przed terminem. Osobno, tylko gdy ktoś jest po terminie:
 * „Klienci zalegają”. Każda liczba otwiera listę z tymi samymi fakturami.
 */
export function ReceivablesTile({ companyId }: { companyId: string }) {
  const [data, setData] = useState<ReceivablesSummary | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setData(null)
    setFailed(false)
    sharedGet(`/api/invoicing/invoices?company_id=${encodeURIComponent(companyId)}&payment=unpaid&include_ksef=1`)
      .then(({ json: j }) => {
        if (!alive) return
        if (!j) return setFailed(true)
        setData(summarizeReceivables((j.invoices ?? []) as ReceivableRow[], new Date().toLocaleDateString('sv-SE')))
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [companyId])

  if (!data) return <TileState label="Należności od klientów" failed={failed} />

  return (
    <div className="flex flex-col gap-2">
      <Link href={SALES_UNPAID_HREF} className={ROW}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[oklch(0.70_0.14_166)] to-[oklch(0.55_0.12_190)] text-white">
          <HandCoins className="h-4 w-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="whitespace-nowrap text-sm font-semibold text-white">Należności od klientów</span>
            <span className="whitespace-nowrap text-sm font-bold tabular-nums text-white">
              {money(data.total)} <span className="text-[10px] font-normal text-white/60">brutto</span>
            </span>
          </span>
          <span className="truncate text-xs text-white/60">
            {data.count === 0 ? (
              'Wszyscy klienci zapłacili'
            ) : (
              <>
                {data.count} {fakturWord(data.count)} do zapłaty przez klientów
                {data.nextDue ? ` · najbliższy termin ${plDate(data.nextDue)}` : ''}
                {data.withoutRate > 0 ? ` · ${data.withoutRate} w walucie bez kursu` : ''}
              </>
            )}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
      </Link>
      {data.overdueCount > 0 && (
        <Link href={SALES_OVERDUE_HREF} className={ROW}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[oklch(0.68_0.19_30)] to-[oklch(0.56_0.20_25)] text-white">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="whitespace-nowrap text-sm font-semibold text-white">Klienci zalegają</span>
              <span className="whitespace-nowrap text-sm font-bold tabular-nums text-[oklch(0.80_0.14_30)]">
                {money(data.overdueTotal)}
              </span>
            </span>
            <span className="truncate text-xs text-white/60">
              {data.overdueCount} {fakturWord(data.overdueCount)} po terminie, w kwocie powyżej
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
        </Link>
      )}
    </div>
  )
}
