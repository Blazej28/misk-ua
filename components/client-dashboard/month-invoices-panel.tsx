'use client'

import { useEffect, useState, type KeyboardEvent } from 'react'
import { FileText, CheckCircle2, ArrowRight, X, FileDown } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { monthLabelLower } from '@/lib/months'
import Link from 'next/link'
import { salesCountText } from '@/lib/client/sales-count'
import { useRouter } from 'next/navigation'
import { PAID_PILL_BASE, PAID_ROW, PaidPillContent, paidPillClass } from '@/components/invoicing/paid-pill'
import {
  type MonthSummary,
  type SaleBasis,
  SALE_BASIS_KEY,
  pln,
  plDate,
} from '@/components/client-dashboard/client-dashboard-model'

/** Biała lista faktur miesiąca na całą szerokość, pod ciemnym nagłówkiem pulpitu (klik w kafel „Sprzedaż” / „Zakupy”). */
export function MonthInvoicesPanel({
  kind,
  month,
  data,
  onClose,
}: {
  kind: 'sales' | 'purchases'
  month: string
  data: MonthSummary | null
  onClose: () => void
}) {
  const router = useRouter()
  const [basis, setBasisState] = useState<SaleBasis>('sale')
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SALE_BASIS_KEY) === 'issue') setBasisState('issue')
    } catch {}
  }, [])
  const setBasis = (b: SaleBasis) => {
    setBasisState(b)
    try {
      window.localStorage.setItem(SALE_BASIS_KEY, b)
    } catch {}
  }
  // Starsza odpowiedź API bez listy wg daty wystawienia: zostaje lista wg daty sprzedaży
  const byIssue = basis === 'issue' && !!data?.sales.issueList
  const sales = (byIssue ? data?.sales.issueList : data?.sales.list) ?? []
  const purchases = data?.purchases.list ?? []
  const isSales = kind === 'sales'
  const drafts = (byIssue ? data?.sales.issueDrafts : data?.sales.drafts) ?? 0
  const issued = data?.sales.totals[byIssue ? 'issue' : 'sale'].count ?? 0
  const count = isSales ? issued + drafts : (data?.purchases.count ?? 0)
  const totals = data?.sales.totals?.[byIssue ? 'issue' : 'sale']
  const cash = data?.sales.cash
  const shown = isSales ? sales.length : purchases.length
  const more = isSales ? '/invoices?tab=sales' : `/invoices?tab=purchases&m=${month}`
  const ROW =
    'cursor-pointer border-t transition-colors hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none [&:hover>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)] [&:focus-visible>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)]'
  const go = (href: string) => router.push(href)
  // Pasek „zapłacone” (sprzedaż bez szkiców), kwoty w PLN
  const paidStats = (() => {
    const rows = isSales
      ? sales
          .filter(i => i.status === 'issued')
          .map(i => ({ paid: i.payment_status === 'paid', amount: Number(i.gross_pln ?? i.gross_total) || 0 }))
      : purchases.map(i => ({ paid: i.payment_status === 'paid', amount: Number(i.gross_pln ?? i.gross_amount) || 0 }))
    const totalAmount = rows.reduce((a, r) => a + r.amount, 0)
    const paidAmount = rows.filter(r => r.paid).reduce((a, r) => a + r.amount, 0)
    const paid = rows.filter(r => r.paid).length
    const pct =
      totalAmount > 0
        ? Math.round((paidAmount / totalAmount) * 100)
        : rows.length
          ? Math.round((paid / rows.length) * 100)
          : 0
    return { total: rows.length, paid, totalAmount, paidAmount, pct }
  })()
  const payCell = (status: string | null | undefined, show: boolean) => (
    <td className="whitespace-nowrap px-3 py-2.5">
      {show ? (
        <span className={`${PAID_PILL_BASE} ${paidPillClass(status)}`}>
          <PaidPillContent status={status} paidLabel={isSales ? 'zapłacona' : 'opłacona'} />
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      )}
    </td>
  )
  const keyGo = (href: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      go(href)
    }
  }

  return (
    <Card id="lista-faktur-miesiaca" className="scroll-mt-4">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-lg">{isSales ? 'Sprzedaż' : 'Zakupy'}</CardTitle>
            <CardDescription>
              {isSales
                ? `Рахунки продажу ${byIssue ? 'за датою виставлення' : 'за датою продажу'}`
                : 'Faktury kosztowe (KSeF, zdjęcia, e-mail)'}
              : {monthLabelLower(month)} ·{' '}
              {isSales ? salesCountText(issued, drafts) : `${count} ${count === 1 ? 'faktura' : 'faktur'}`}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="outline" size="sm" asChild>
              <Link href={more}>
                Wszystkie
                <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label="Zamknij listę">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {isSales && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div
              role="radiogroup"
              aria-label="Місяць продажу за"
              className="inline-flex rounded-lg bg-muted p-0.5 text-sm"
            >
              {(
                [
                  ['sale', 'За датою продажу'],
                  ['issue', 'За датою виставлення'],
                ] as const
              ).map(([b, label]) => (
                <button
                  key={b}
                  type="button"
                  role="radio"
                  aria-checked={basis === b}
                  onClick={() => setBasis(b)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors ${basis === b ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {totals && (
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm tabular-nums">
                <span className="text-muted-foreground">
                  Разом без ПДВ <span className="font-semibold text-foreground">{pln(totals.net)}</span>
                </span>
                <span className="text-muted-foreground">
                  ПДВ <span className="font-medium text-foreground">{pln(totals.vat)}</span>
                </span>
                <span className="text-muted-foreground">
                  Разом з ПДВ <span className="font-bold text-foreground">{pln(totals.gross)}</span>
                </span>
              </div>
            )}
          </div>
        )}
        {isSales && totals && cash?.reports ? (
          <p className="mt-1 text-right text-xs text-muted-foreground">
            Суми з рахунків. Касовий апарат цього місяця: без ПДВ {pln(cash.net)}, з ПДВ {pln(cash.gross)} (враховано в
            плитці продажу).
          </p>
        ) : null}
        {paidStats.total > 0 && (
          <div className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-600/15 dark:bg-emerald-500/10 dark:ring-emerald-400/20">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p className="flex items-center gap-2 font-medium text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {paidStats.paid === paidStats.total
                  ? isSales
                    ? 'Wszystkie faktury zapłacone – brawo!'
                    : 'Wszystkie faktury opłacone – brawo!'
                  : `${isSales ? 'Zapłacone przez klientów' : 'Opłacone'}: ${paidStats.paid} z ${paidStats.total}`}
              </p>
              <p className="tabular-nums text-emerald-800/80 dark:text-emerald-300/80">
                {pln(paidStats.paidAmount)} z {pln(paidStats.totalAmount)}
              </p>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-emerald-600/15"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={paidStats.pct}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-[width] duration-700"
                style={{ width: `${paidStats.pct}%` }}
              />
            </div>
          </div>
        )}
      </CardHeader>
      <CardContent className="px-0 pb-2 sm:px-0">
        {shown === 0 ? (
          <div className="py-8 text-center text-muted-foreground">
            {isSales ? (
              <FileText className="mx-auto mb-2 h-8 w-8 opacity-50" />
            ) : (
              <FileDown className="mx-auto mb-2 h-8 w-8 opacity-50" />
            )}
            <p className="text-sm">
              {isSales ? 'Brak faktur sprzedaży w tym miesiącu' : 'Brak faktur zakupowych w tym miesiącu'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-6 py-2 font-medium">{isSales ? 'Nabywca' : 'Dostawca'}</th>
                  <th className="px-3 py-2 font-medium">Numer</th>
                  <th className="px-3 py-2 font-medium">
                    {isSales ? (byIssue ? 'Дата виставлення' : 'Дата продажу') : 'Data'}
                  </th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">Źródło</th>
                  <th className="px-3 py-2 font-medium">Płatność</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Netto</th>
                  <th className="px-6 py-2 text-right font-medium">Brutto</th>
                </tr>
              </thead>
              <tbody>
                {isSales
                  ? sales.map(inv => {
                      const href = inv.source === 'ksef' ? `/ksef/${inv.id}` : `/invoices/sales/${inv.id}`
                      return (
                        <tr
                          key={`${inv.source}-${inv.id}`}
                          tabIndex={0}
                          className={`${ROW} ${inv.status === 'issued' && inv.payment_status === 'paid' ? PAID_ROW : ''}`}
                          onClick={() => go(href)}
                          onKeyDown={keyGo(href)}
                        >
                          <td className="max-w-[18rem] truncate px-6 py-2.5 font-medium">{inv.buyer_name ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5">{inv.number ?? 'Szkic'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                            {byIssue ? plDate(inv.issue_date) : plDate(inv.sale_date || inv.issue_date)}
                            {inv.sale_date && inv.sale_date !== inv.issue_date && (
                              <span className="block text-[11px]">
                                {byIssue ? `прод. ${plDate(inv.sale_date)}` : `вист. ${plDate(inv.issue_date)}`}
                              </span>
                            )}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-muted-foreground md:table-cell">
                            {inv.source === 'ksef' ? 'KSeF' : 'aplikacja'}
                          </td>
                          {payCell(inv.payment_status, inv.status === 'issued')}
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">
                            {pln(inv.net)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-2.5 text-right font-semibold tabular-nums">
                            {pln(inv.gross_total, inv.currency || 'UAH')}
                          </td>
                        </tr>
                      )
                    })
                  : purchases.map(inv => {
                      const href = `/ksef/${inv.id}?from=invoices`
                      return (
                        <tr
                          key={inv.id}
                          tabIndex={0}
                          className={`${ROW} ${inv.payment_status === 'paid' ? PAID_ROW : ''}`}
                          onClick={() => go(href)}
                          onKeyDown={keyGo(href)}
                        >
                          <td className="max-w-[18rem] truncate px-6 py-2.5 font-medium">{inv.seller_name ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5">{inv.invoice_number ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                            {plDate(inv.issue_date)}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-muted-foreground md:table-cell">
                            {inv.origin === 'photo' ? 'zdjęcie / e-mail' : inv.origin === 'misk' ? 'MiSK' : 'KSeF'}
                          </td>
                          {payCell(inv.payment_status, true)}
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">
                            {pln(inv.net)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-2.5 text-right font-semibold tabular-nums">
                            {pln(inv.gross_amount, inv.currency || 'UAH')}
                          </td>
                        </tr>
                      )
                    })}
              </tbody>
            </table>
            {count > shown && (
              <p className="border-t px-6 pt-2 text-xs text-muted-foreground">
                Pokazano {shown} z {count}. Resztę zobaczysz po kliknięciu „Wszystkie”.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
