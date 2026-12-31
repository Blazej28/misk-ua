'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { FT_UI } from '@/lib/invoicing/foreign-trade-country'
import type { FxSummary } from '@/lib/invoicing/fx-settlement'
import { api } from './api'

type FxData =
  | { foreign: false }
  | ({
      foreign: true
      currency: string
      home_currency: string
      source: string
      invoice_rate: number | null
      invoice_rate_date: string | null
    } & FxSummary)

const fmt = (n: number, cur: string) =>
  new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: cur }).format(n)
const d = (iso?: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

/** Karta na podglądzie faktury walutowej: wpłaty po kursie z dnia zapłaty i różnice kursowe zrealizowane. */
export function FxSettlementCard({ invoiceId, reloadKey }: { invoiceId: string; reloadKey?: unknown }) {
  const [data, setData] = useState<FxData | null>(null)
  useEffect(() => {
    let off = false
    api<FxData>(`/api/invoicing/invoices/${invoiceId}/fx`)
      .then(r => !off && setData(r))
      .catch(() => !off && setData(null))
    return () => {
      off = true
    }
  }, [invoiceId, reloadKey])
  if (!data || !data.foreign) return null
  const home = data.home_currency
  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm print:hidden" data-fx-settlement>
      <div className="flex items-center gap-2">
        <ArrowLeftRight className="h-5 w-5 text-muted-foreground" />
        <h2 className="font-semibold">{FT_UI.fxTitle}</h2>
      </div>
      <p className="text-xs text-muted-foreground">{FT_UI.fxRule}</p>
      <p>
        {FT_UI.fxInvoiceRate}: <b>{data.invoice_rate ?? '—'}</b>{' '}
        {data.invoice_rate_date ? `(${data.source}, ${d(data.invoice_rate_date)})` : ''}
      </p>
      {data.rows.length === 0 ? (
        <p className="text-muted-foreground">{FT_UI.fxNone}</p>
      ) : (
        <table className="w-full text-xs tabular-nums">
          <thead className="text-muted-foreground">
            <tr className="border-b text-left">
              <th className="py-1">{FT_UI.fxPayment}</th>
              <th className="py-1 text-right">{FT_UI.fxPaymentRate}</th>
              <th className="py-1 text-right">{FT_UI.fxDiff}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r.id ?? i} className="border-b last:border-0">
                <td className="py-1">
                  {r.advance ? (
                    <>
                      <span>Zaliczka</span> <span data-no-i18n>{r.advance}</span>
                    </>
                  ) : (
                    d(r.payment_date)
                  )}{' '}
                  · {fmt(r.amount, data.currency)}
                </td>
                <td className="py-1 text-right">
                  {r.exchange_rate ? `${r.exchange_rate} (${r.exchange_rate_table || d(r.exchange_rate_date)})` : '—'}
                </td>
                <td
                  className={`py-1 text-right font-medium ${r.diff == null ? '' : r.diff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}
                >
                  {r.diff == null ? '—' : fmt(r.diff, home)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.rows.length > 0 && (
        <p>
          {FT_UI.fxTotal}: <b>{fmt(data.total, home)}</b>
          {data.positive ? ` · ${FT_UI.fxPositive}: ${fmt(data.positive, home)}` : ''}
          {data.negative ? ` · ${FT_UI.fxNegative}: ${fmt(data.negative, home)}` : ''}
        </p>
      )}
      {data.missing > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{FT_UI.fxMissing}</p>}
    </div>
  )
}
