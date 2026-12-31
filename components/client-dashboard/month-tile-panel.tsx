'use client'

import { APP_LOCALE } from '@/lib/country'
import { ArrowRight, X } from 'lucide-react'
import { monthLabelLower } from '@/lib/months'
import Link from 'next/link'
import { type MonthSummary, pln, plDate } from '@/components/client-dashboard/client-dashboard-model'

/** Lista faktur pod kafelkiem „Sprzedaż” / „Zakupy” / „VAT (szacunek)” na pulpicie. */
export function MonthTilePanel({
  kind,
  month,
  data,
  onClose,
}: {
  kind: 'sales' | 'purchases' | 'vat' | 'tax'
  month: string
  data: MonthSummary | null
  onClose: () => void
}) {
  const sales = data?.sales.list ?? []
  // VAT należny wg daty obowiązku podatkowego, VAT naliczony wg miesiąca odliczenia
  const vatSales = data?.sales.vatList ?? sales
  const purchases = data?.purchases.list ?? []
  const vatPurchases = data?.purchases.vatList ?? purchases
  const t = data?.incomeTax
  const title =
    kind === 'sales'
      ? 'Faktury sprzedaży'
      : kind === 'purchases'
        ? 'Faktury zakupowe'
        : kind === 'vat'
          ? 'Zestawienie VAT'
          : t?.missing
            ? 'Podatek dochodowy'
            : `${t?.label ?? 'Podatek'} (szacunek)`
  const more =
    kind === 'tax'
      ? { href: '/rozliczenie', label: 'Rozliczenie miesiąca i zaliczki' }
      : kind === 'sales'
        ? { href: '/invoices?tab=sales', label: 'Wszystkie w Faktury → Sprzedaż' }
        : kind === 'purchases'
          ? { href: `/invoices?tab=purchases&m=${month}`, label: 'Wszystkie w Faktury → Zakupy' }
          : { href: '/invoices/vat', label: 'Реєстр ПДВ' }

  const saleRow = (inv: (typeof sales)[number], showVat: boolean) => (
    <li key={`s-${inv.source}-${inv.id}`}>
      <Link
        href={inv.source === 'ksef' ? `/ksef/${inv.id}` : `/invoices/sales/${inv.id}`}
        className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-white/[0.08]"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-white/90">{inv.buyer_name ?? '-'}</span>
          <span className="block truncate text-xs text-white/50">
            {inv.number ?? 'Szkic'} ·{' '}
            {showVat || !inv.sale_date || inv.sale_date === inv.issue_date
              ? plDate(inv.issue_date)
              : `продаж ${plDate(inv.sale_date)}`}
            {inv.source === 'ksef' ? ' · KSeF' : ''}
          </span>
        </span>
        <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-white/90">
          {showVat ? pln(inv.vat) : pln(inv.gross_total, inv.currency || 'UAH')}
          {showVat && <span className="block text-[11px] font-normal text-white/55">VAT należny</span>}
        </span>
      </Link>
    </li>
  )
  const purchaseRow = (inv: (typeof purchases)[number], showVat: boolean) => (
    <li key={`p-${inv.id}`}>
      <Link
        href={`/ksef/${inv.id}?from=invoices`}
        className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-white/[0.08]"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-white/90">{inv.seller_name ?? '-'}</span>
          <span className="block truncate text-xs text-white/50">
            {inv.invoice_number ?? '-'} · {plDate(inv.issue_date)} ·{' '}
            {inv.origin === 'photo' ? 'zdjęcie / e-mail' : inv.origin === 'misk' ? 'MiSK' : 'KSeF'}
          </span>
        </span>
        <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-white/90">
          {showVat ? pln(inv.vat) : pln(inv.gross_amount, inv.currency || 'UAH')}
          {showVat && <span className="block text-[11px] font-normal text-white/55">VAT naliczony</span>}
        </span>
      </Link>
    </li>
  )
  const empty = (text: string) => <p className="px-2.5 py-3 text-sm text-white/50">{text}</p>

  return (
    <div className="mt-3 rounded-xl bg-white/[0.06] p-3 ring-1 ring-white/15">
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <p className="text-sm font-semibold text-white/90">
          {title}: {monthLabelLower(month)}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-white/55 hover:bg-white/10 hover:text-white"
          aria-label="Zwiń listę"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-80 overflow-y-auto">
        {kind === 'sales' &&
          (sales.length ? <ul>{sales.map(i => saleRow(i, false))}</ul> : empty('Brak faktur sprzedaży w tym miesiącu'))}
        {kind === 'purchases' &&
          (purchases.length ? (
            <ul>{purchases.map(i => purchaseRow(i, false))}</ul>
          ) : (
            empty('Brak faktur zakupowych w tym miesiącu')
          ))}
        {kind === 'tax' && t && (
          <div className="space-y-1 px-2.5 py-1 text-sm text-white/80 tabular-nums">
            <p className="flex justify-between gap-3">
              <span>Przychód (sprzedaż netto{data?.sales.cash?.reports ? ' z kasą' : ''})</span>
              <span>{pln(t.revenue)}</span>
            </p>
            {t.base !== 'revenue' && (
              <>
                <p className="flex justify-between gap-3">
                  <span>Koszty (zakupy {t.vatPayer ? 'netto' : 'brutto'}, wypłaty)</span>
                  <span>− {pln(t.costs)}</span>
                </p>
                {!!t.payrollEstimate && (
                  <p className="flex justify-between gap-3 text-xs text-white/55">
                    <span>w tym wypłaty (szacunek ze składek ZUS)</span>
                    <span>{pln(t.payrollEstimate)}</span>
                  </p>
                )}
                <p className="flex justify-between gap-3 border-t border-white/10 pt-1 font-medium text-white/90">
                  <span>{t.income < 0 ? 'Strata' : 'Dochód'}</span>
                  <span>{pln(t.income)}</span>
                </p>
              </>
            )}
            <p className="flex justify-between gap-3">
              <span>Stawka</span>
              <span>
                {t.missing
                  ? 'forma opodatkowania nieustawiona'
                  : t.base === 'none'
                    ? '—'
                    : `${(t.rate * 100).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })}%`}
              </span>
            </p>
            {t.base === 'income' && t.ytd && (
              <>
                <p className="pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">
                  {t.ytd.since && !t.ytd.since.endsWith('-01')
                    ? 'Od ostatniej zaliczki rozliczonej przez księgową'
                    : 'Od 1 stycznia'}
                </p>
                <p className="flex justify-between gap-3">
                  <span>Przychód</span>
                  <span>{pln(t.ytd.revenue)}</span>
                </p>
                <p className="flex justify-between gap-3">
                  <span>Koszty</span>
                  <span>− {pln(t.ytd.costs)}</span>
                </p>
                <p className="flex justify-between gap-3 border-t border-white/10 pt-1 font-medium text-white/90">
                  <span>{t.ytd.income < 0 ? 'Strata' : 'Dochód'}</span>
                  <span>{pln(t.ytd.income)}</span>
                </p>
                <p className="flex justify-between gap-3">
                  <span>Podatek od tego dochodu</span>
                  <span>{pln(t.ytd.tax)}</span>
                </p>
                <p className="flex justify-between gap-3">
                  <span>Zaliczki za poprzednie miesiące</span>
                  <span>− {pln(t.ytd.paidBefore)}</span>
                </p>
              </>
            )}
            <p className="flex justify-between gap-3 border-t border-white/10 pt-1 font-semibold text-white">
              <span>{t.label} (szacunek)</span>
              <span>{pln(t.tax)}</span>
            </p>
            {t.fromAccountant != null && (
              <p className="flex justify-between gap-3 text-white/90">
                <span>od księgowej</span>
                <span>{pln(t.fromAccountant)}</span>
              </p>
            )}
            <p className="pt-2 text-xs text-white/50">
              Liczone wg przepisów: przychód w dniu sprzedaży (nie później niż w dniu wystawienia faktury), koszt w dniu
              zaksięgowania (przed zaksięgowaniem: data faktury), zaliczka narastająco minus zaliczki za poprzednie
              miesiące. Wypłaty z list płac, a gdy ich nie ma, w spółce na CIT szacowane ze składek ZUS. Bez strat z lat
              ubiegłych i kosztów, których nie ma w programie, więc kwota od księgowej może być inna.
              {t.note ? ` ${t.note}.` : ''}
            </p>
          </div>
        )}
        {kind === 'vat' && (
          <>
            <p className="px-2.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">
              VAT należny (sprzedaż)
            </p>
            {vatSales.length ? (
              <ul>{vatSales.filter(i => i.status === 'issued').map(i => saleRow(i, true))}</ul>
            ) : (
              empty('Brak faktur sprzedaży')
            )}
            {data?.sales.cash?.reports ? (
              <p className="flex justify-between gap-3 px-2.5 py-2 text-sm text-white/80">
                <span>Kasa fiskalna ({data.sales.cash.reports} rap.)</span>
                <span className="font-semibold tabular-nums">{pln(data.sales.cash.vat)}</span>
              </p>
            ) : null}
            <p className="mt-2 px-2.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">
              VAT naliczony (zakupy)
            </p>
            {vatPurchases.length ? (
              <ul>{vatPurchases.map(i => purchaseRow(i, true))}</ul>
            ) : (
              empty('Brak faktur zakupowych')
            )}
          </>
        )}
      </div>
      <div className="mt-2 flex justify-end border-t border-white/10 px-1 pt-2">
        <Link
          href={more.href}
          className="inline-flex items-center gap-1 text-sm font-medium text-white/80 hover:text-white hover:underline"
        >
          {more.label}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  )
}
