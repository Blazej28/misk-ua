'use client'

import { APP_LOCALE } from '@/lib/country'
import { DiscreetLimits } from '@/components/office/limits-card'
import { LIMITS_CARD_ENABLED } from '@/lib/office/limits-flag'
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Building2,
  BanknoteIcon,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  FolderOpen,
  Loader2,
  Orbit,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MonthBalanceTile } from '@/components/client/month-balance-tile'
import { JDG_MONTH_STATUS_LABELS } from '@/lib/types'
import { shiftMonth, monthLabel, monthLabelLower } from '@/lib/months'
import Link from 'next/link'
import { TaxInfoUpload } from '@/components/tax/tax-info-upload'
import { PurchasesDueTile } from '@/components/client/purchases-due-tile'
import { ReceivablesTile } from '@/components/client/receivables-tile'
import { MoneyTile } from '@/components/client/money-tile'
import {
  companyTitleSize,
  STATUS_TONE,
  pln,
  plDate,
  TILE,
  TILE_ON,
} from '@/components/client-dashboard/client-dashboard-model'
import { salesCountText } from '@/lib/client/sales-count'
import { MonthTilePanel } from '@/components/client-dashboard/month-tile-panel'
import type { ClientDashboardState } from './use-client-dashboard'

/** embedded = nowy układ: część „Miesiąc w liczbach” pod ekranem „Dziś”, bez kwot, które są już wyżej */
export function ClientHero({ a, embedded = false }: { a: ClientDashboardState; embedded?: boolean }) {
  const {
    activeCompany,
    thisMonth,
    month,
    setMonth,
    data,
    loading,
    error,
    setOpenPaymentModal,
    openTile,
    setOpenTile,
    toggleTile,
    companyId,
    access,
    currentUser,
    view,
    load,
    items,
    checklist,
    openItems,
    isCurrent,
    taxes,
    shortName,
  } = a
  // Ekran pokazuje te części tylko przy wybranej firmie (wcześniejszy return w page.tsx)
  if (!activeCompany) return null
  const Title = embedded ? 'h2' : 'h1'
  // Bez danych nie ma zera: „…” w czasie wczytywania, kreska po błędzie
  const none = error ? '—' : '…'
  const amount = (v: number | undefined) => (v === undefined ? none : pln(v))
  return (
    <section className="@container/hero relative overflow-hidden rounded-3xl border border-white/10 bg-[linear-gradient(135deg,oklch(0.27_0.09_262)_0%,oklch(0.21_0.07_262)_55%,oklch(0.24_0.07_215)_100%)] p-5 text-white shadow-lift sm:p-6">
      <div className="pointer-events-none absolute -top-24 -left-20 h-72 w-72 rounded-full bg-[oklch(0.70_0.14_166/0.28)] blur-3xl" />
      <div className="pointer-events-none absolute -right-16 -bottom-28 h-80 w-80 rounded-full bg-[oklch(0.82_0.11_85/0.16)] blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(oklch(1_0_0/0.06)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(180deg,black,transparent_70%)]" />

      {/* Kolumna „Co trzeba zrobić” obok dopiero, gdy sam panel ma ≥ 1152 px (liczy się szerokość panelu, nie okna –
            menu boczne zabiera miejsce); min-w-0, żeby długa nazwa firmy nie rozpychała panelu w bok */}
      <div className="relative flex flex-col gap-6 @6xl/hero:flex-row @6xl/hero:items-stretch">
        <div className="@container/main min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15 backdrop-blur">
              <Building2 className="h-4 w-4 text-[oklch(0.85_0.12_166)]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/55">
                {embedded ? 'Miesiąc w liczbach' : 'Panel klienta'}
              </p>
              {/* Nazwa w jednej linii: forma prawna skrócona, mniejsza czcionka dla długich nazw, reszta ucięta wielokropkiem */}
              <Title
                className={`truncate font-bold tracking-tight text-white ${companyTitleSize(shortName)}`}
                title={activeCompany.name}
              >
                {shortName}
              </Title>
            </div>
          </div>

          {/* Wybór miesiąca */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center rounded-xl bg-white/10 p-1 ring-1 ring-white/15 backdrop-blur">
              <button
                type="button"
                onClick={() => setMonth(m => shiftMonth(m, -1))}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Poprzedni miesiąc"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="flex min-w-[150px] items-center justify-center gap-2 px-2 text-sm font-semibold">
                <Calendar className="h-4 w-4 text-[oklch(0.85_0.12_166)]" />
                {monthLabel(month)}
              </span>
              <button
                type="button"
                onClick={() => setMonth(m => shiftMonth(m, 1))}
                disabled={isCurrent}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                aria-label="Następny miesiąc"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {!isCurrent && (
              <button
                type="button"
                onClick={() => setMonth(thisMonth)}
                className="text-xs font-medium text-white/65 underline-offset-4 hover:text-white hover:underline"
              >
                Wróć do bieżącego
              </button>
            )}
            {checklist ? (
              <Badge
                variant="outline"
                className={`${STATUS_TONE[checklist.month_status] ?? 'bg-white/15 text-white'} border-0 px-3 py-1 text-xs font-semibold shadow-sm`}
              >
                {JDG_MONTH_STATUS_LABELS[checklist.month_status] ?? checklist.month_status}
              </Badge>
            ) : (
              data && (
                <Badge variant="outline" className="border-white/20 px-3 py-1 text-xs text-white/75">
                  Miesiąc nierozpoczęty
                </Badge>
              )
            )}
            {loading && <Loader2 className="h-4 w-4 animate-spin text-white/60" />}
            {/* Panel inwestora (portfel biznesowy) – jedyne wejście w programie: Właściciel firmy albo udziałowiec z dostępem (nie ma go w menu) */}
            {(access?.role === 'company_owner' || access?.isSuperAdmin || currentUser?.investor) && (
              <Link
                href="/inwestor"
                className="ml-auto inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#0ea5c6]/30 via-[#8b5cf6]/30 to-[#e0468a]/30 px-3.5 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:from-[#0ea5c6]/45 hover:via-[#8b5cf6]/45 hover:to-[#e0468a]/45"
                title="MiSK – Twój portfel biznesowy: ile zarabiają Twoje spółki, wkłady, ROI, granty"
              >
                <Orbit className="h-4 w-4" />
                Panel inwestora
              </Link>
            )}
            {/* Węższy ekran: kolumna z „Dodaj dokument” jest niżej, więc przycisk także tutaj */}
            <Link
              href="/client/documents?upload=1"
              className="ml-auto inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-[oklch(0.25_0.08_262)] shadow-[0_8px_20px_-8px_oklch(0_0_0/0.5)] transition-all hover:-translate-y-px hover:bg-white/95 @6xl/hero:hidden"
            >
              <Upload className="h-4 w-4" />
              Dodaj dokument
            </Link>
          </div>

          {/* Bilans miesiąca i kafel „VAT od księgowej” w jednym rzędzie, w siatce kafelków miesiąca */}
          {(() => {
            const wide = view.invoices && view.documents
            // Kafel VAT tylko u czynnego płatnika VAT (forma firmy, jak menu)
            const vatTile = view.finance && activeCompany.vat_payer !== false
            return (
              <div
                data-tour="client-month"
                className={`mt-5 grid items-stretch gap-3 ${!vatTile ? '' : wide ? 'grid-cols-1 @sm/main:grid-cols-2 @4xl/main:grid-cols-4' : 'max-w-2xl grid-cols-1 @md/main:grid-cols-2'}`}
              >
                {/* Bilans miesiąca: sprzedaż netto minus koszty netto, zielony na plus, czerwony na minus (zamiast paska kompletności dokumentów) */}
                {wide &&
                  (() => {
                    const zus = taxes.find(t => t.key === 'zus')
                    const pit = taxes.find(t => t.key === 'pit')
                    const it = data?.incomeTax
                    // Podatek dochodowy firmy od księgowej (bez PIT-4 – to podatek pracowników z list płac), inaczej szacunek
                    const pitOwn = (pit?.rows ?? []).filter(r => r.tax_type !== 'PIT4')
                    const incomeTax =
                      pitOwn.length > 0
                        ? {
                            label: pit!.label,
                            amount: pitOwn.reduce((a, r) => a + (Number(r.amount) || 0), 0),
                            estimate: false,
                          }
                        : it && it.base !== 'none'
                          ? { label: it.label, amount: it.tax, estimate: true }
                          : null
                    return (
                      <div
                        className={`min-w-0 ${!vatTile ? 'max-w-3xl' : data?.incomeTax ? '@sm/main:col-span-2 @4xl/main:col-span-3' : '@sm/main:col-span-2'}`}
                      >
                        <MonthBalanceTile
                          sales={data?.sales.net ?? null}
                          costs={data?.purchases.net ?? null}
                          incomeTax={incomeTax}
                          social={view.finance && zus?.set ? { label: zus.label, amount: zus.amount } : null}
                          loading={loading}
                          empty={none}
                          fmt={v => pln(v)}
                        />
                      </div>
                    )
                  })()}

                {/* VAT od księgowej: kwota z „Informacji o zobowiązaniach” (PDF) albo status oczekiwania */}
                {vatTile &&
                  (() => {
                    const v = taxes.find(t => t.key === 'vat')!
                    const rest = Math.max(0, Math.round((v.amount - v.paidAmount) * 100) / 100)
                    // Kafel obok bilansu miesiąca, w kolumnie nad CIT/PIT (albo nad VAT, gdy kafla podatku dochodowego nie ma)
                    const col = wide
                      ? data?.incomeTax
                        ? '@sm/main:col-span-2 @4xl/main:col-span-1 @4xl/main:col-start-4'
                        : '@sm/main:col-span-2 @4xl/main:col-span-1 @4xl/main:col-start-3'
                      : 'col-span-1'
                    return (
                      <div
                        className={`${col} flex min-w-0 flex-col gap-2 rounded-xl bg-white/[0.06] px-4 py-3 ring-1 ring-white/10`}
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                          VAT od księgowej
                        </p>
                        {v.set ? (
                          <div>
                            <p className="text-lg font-bold tabular-nums">{pln(v.paid ? v.amount : rest)}</p>
                            <p
                              className={`text-xs ${v.overdue ? 'font-semibold text-[oklch(0.80_0.17_25)]' : 'text-white/60'}`}
                            >
                              {v.paid
                                ? 'opłacone'
                                : v.overdue
                                  ? `po terminie (${plDate(v.due)})`
                                  : `do zapłaty do ${plDate(v.due)}`}
                              {v.partial ? ` · zapłacono ${pln(v.paidAmount)}` : ''}
                            </p>
                          </div>
                        ) : (
                          <p className="text-sm text-white/80">
                            {data
                              ? 'Czeka na informację od księgowej'
                              : error
                                ? 'Nie udało się wczytać'
                                : 'Wczytujemy…'}
                          </p>
                        )}
                        <div className="flex flex-col gap-1.5">
                          {v.set && !v.paid && (
                            <Button
                              size="sm"
                              className="h-8 w-full bg-white text-[oklch(0.25_0.08_262)] hover:bg-white/90"
                              onClick={() => setOpenPaymentModal('vat')}
                            >
                              <BanknoteIcon className="mr-2 h-4 w-4" />
                              Jak zapłacić
                            </Button>
                          )}
                          {companyId && (
                            <TaxInfoUpload
                              companyId={companyId}
                              onDone={load}
                              size="sm"
                              label="Wgraj PDF od księgowej"
                              className="h-auto min-h-8 w-full whitespace-normal py-1.5 leading-tight border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                            />
                          )}
                        </div>
                      </div>
                    )
                  })()}
              </div>
            )
          })()}

          {/* Liczby miesiąca */}
          {(view.invoices || view.documents) && (
            <div
              className={`mt-4 grid gap-3 ${view.invoices && view.documents ? 'grid-cols-1 @sm/main:grid-cols-2 @4xl/main:grid-cols-4' : 'max-w-2xl grid-cols-1 @sm/main:grid-cols-2'}`}
            >
              {view.invoices && (
                <button
                  type="button"
                  aria-expanded={openTile === 'sales'}
                  onClick={() => toggleTile('sales')}
                  className={`${TILE} ${openTile === 'sales' ? TILE_ON : ''}`}
                >
                  <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                    Sprzedaż{' '}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${openTile === 'sales' ? 'rotate-180' : ''}`}
                    />
                  </p>
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-1 text-lg font-bold tabular-nums">
                    <span className="whitespace-nowrap">{amount(data?.sales.net)}</span>{' '}
                    <span className="text-xs font-medium text-white/50">netto</span>
                  </p>
                  <p className="text-xs text-white/55">
                    {data ? salesCountText(data.sales.issued, data.sales.drafts) : none}
                    {data?.sales.cash?.reports ? ` + kasa ${pln(data.sales.cash.gross)} brutto` : ''}
                  </p>
                  <p className="text-[11px] text-white/55 tabular-nums">brutto {amount(data?.sales.gross)}</p>
                </button>
              )}
              {view.documents && (
                <button
                  type="button"
                  aria-expanded={openTile === 'purchases'}
                  onClick={() => toggleTile('purchases')}
                  className={`${TILE} ${openTile === 'purchases' ? TILE_ON : ''}`}
                >
                  <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                    Zakupy{' '}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${openTile === 'purchases' ? 'rotate-180' : ''}`}
                    />
                  </p>
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-1 text-lg font-bold tabular-nums">
                    <span className="whitespace-nowrap">{amount(data?.purchases.net)}</span>{' '}
                    <span className="text-xs font-medium text-white/50">netto</span>
                  </p>
                  <p className="text-xs text-white/55">{data ? `${data.purchases.count} faktur kosztowych` : none}</p>
                  <p className="text-[11px] text-white/55 tabular-nums">brutto {amount(data?.purchases.gross)}</p>
                </button>
              )}
              {view.invoices &&
                view.documents &&
                activeCompany.vat_payer !== false &&
                (() => {
                  const vatOut = data?.sales.vat
                  const vatIn = data?.purchases.vat
                  const diff = data ? Math.round((data.sales.vat - data.purchases.vat) * 100) / 100 : null
                  return (
                    <div
                      className={`${TILE} hover:bg-white/[0.06]`}
                      title="VAT należny wg daty sprzedaży albo wystawienia faktury (tej, wg której rozlicza księgowa), VAT naliczony z faktur otrzymanych w tym miesiącu albo zaksięgowanych na ten miesiąc"
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                        VAT (szacunek)
                      </p>
                      <p
                        className={`mt-1 text-lg font-bold tabular-nums ${diff === null ? '' : diff > 0 ? 'text-[oklch(0.85_0.15_75)]' : 'text-[oklch(0.82_0.14_160)]'}`}
                      >
                        {diff === null ? none : pln(Math.abs(diff))}
                      </p>
                      <p className="text-xs text-white/55">
                        {diff === null
                          ? error
                            ? 'nie udało się wczytać'
                            : 'wczytujemy'
                          : diff > 0
                            ? 'do zapłaty'
                            : diff < 0
                              ? 'do zwrotu / przeniesienia'
                              : 'bez dopłaty'}
                      </p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-white/55 tabular-nums">
                        <p className="flex flex-wrap justify-between gap-x-2">
                          <span>należny (sprzedaż)</span>
                          <span>{amount(vatOut)}</span>
                        </p>
                        <p className="flex flex-wrap justify-between gap-x-2">
                          <span>naliczony (zakupy)</span>
                          <span>{amount(vatIn)}</span>
                        </p>
                      </div>
                    </div>
                  )
                })()}
              {view.invoices &&
                view.documents &&
                data?.incomeTax &&
                (() => {
                  const t = data.incomeTax
                  return (
                    <button
                      type="button"
                      aria-expanded={openTile === 'tax'}
                      onClick={() => toggleTile('tax')}
                      className={`${TILE} ${openTile === 'tax' ? TILE_ON : ''}`}
                    >
                      <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                        {t.missing ? 'Podatek dochodowy' : `${t.label} (szacunek)`}{' '}
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${openTile === 'tax' ? 'rotate-180' : ''}`}
                        />
                      </p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-[oklch(0.85_0.15_75)]">
                        {t.missing ? '–' : pln(t.tax)}
                      </p>
                      <p className="text-xs text-white/55">
                        {t.missing
                          ? 'ustaw formę opodatkowania w danych firmy'
                          : t.base === 'none'
                            ? 'bez zaliczki miesięcznej'
                            : t.base === 'revenue'
                              ? `${(t.rate * 100).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })}% od przychodu`
                              : 'zaliczka za miesiąc'}
                      </p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-white/55 tabular-nums">
                        <p className="flex flex-wrap justify-between gap-x-2">
                          <span>{t.base === 'revenue' ? 'przychód' : 'dochód'}</span>
                          <span>{pln(t.base === 'revenue' ? t.revenue : t.income)}</span>
                        </p>
                        {t.base === 'income' && t.ytd && (
                          <p className="flex flex-wrap justify-between gap-x-2">
                            <span>
                              {t.ytd.since && !t.ytd.since.endsWith('-01')
                                ? 'dochód od ostatniej zaliczki'
                                : 'dochód od 1 stycznia'}
                            </span>
                            <span>{pln(t.ytd.income)}</span>
                          </p>
                        )}
                        {t.fromAccountant != null && (
                          <p className="flex flex-wrap justify-between gap-x-2 font-semibold text-white/80">
                            <span>od księgowej</span>
                            <span>{pln(t.fromAccountant)}</span>
                          </p>
                        )}
                      </div>
                    </button>
                  )
                })()}
            </div>
          )}

          {/* Limity roczne dyskretnie: cicha linijka, ostrzeżenie dopiero blisko progu (bez dużej karty limitów) */}
          {!LIMITS_CARD_ENABLED && view.invoices && (
            <DiscreetLimits key={`dl-${activeCompany.id}`} companyId={activeCompany.id} />
          )}

          {openTile === 'tax' && (
            <MonthTilePanel kind={openTile} month={month} data={data} onClose={() => setOpenTile(null)} />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-md @6xl/hero:w-[360px] @6xl/hero:shrink-0 @7xl/hero:w-[400px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Co trzeba zrobić</p>
          {error ? (
            <p className="text-sm text-white/75">{error}</p>
          ) : openItems.length > 0 ? (
            <ul className="space-y-2.5">
              {openItems.slice(0, 4).map(item => (
                <li key={item.id} className="flex items-start gap-2.5 text-sm text-white/90">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[oklch(0.80_0.15_70/0.18)]">
                    <AlertTriangle className="h-3 w-3 text-[oklch(0.85_0.15_75)]" />
                  </span>
                  <span>{item.name}</span>
                </li>
              ))}
              {openItems.length > 4 && (
                <li className="text-sm text-white/55">
                  <Link href="/client/checklist" className="hover:text-white hover:underline">
                    +{openItems.length - 4} więcej…
                  </Link>
                </li>
              )}
            </ul>
          ) : items.length > 0 ? (
            <div className="flex items-center gap-2 text-sm text-[oklch(0.85_0.12_166)]">
              <CheckCircle2 className="h-4 w-4" />
              <span>Wszystkie dokumenty dostarczone!</span>
            </div>
          ) : !data ? (
            <p className="text-sm text-white/70">Wczytujemy…</p>
          ) : (
            <p className="text-sm text-white/70">
              Księgowa nie przygotowała listy dokumentów za {monthLabelLower(month)}. Wrzucaj je na bieżąco, a da znać,
              jeśli czegoś zabraknie.
            </p>
          )}
          {(view.documents || view.invoices || view.bank) && (
            <div className="mt-auto flex flex-col gap-2">
              {/* Ile mam (rachunki), kto zalega mnie (sprzedaż) i komu ja muszę zapłacić (zakupy) – jedno pod drugim */}
              {view.bank && !embedded && <MoneyTile key={`money-${activeCompany.id}`} companyId={activeCompany.id} />}
              {view.invoices && !embedded && (
                <ReceivablesTile key={`rec-${activeCompany.id}`} companyId={activeCompany.id} />
              )}
              {view.documents && <PurchasesDueTile key={`pur-${activeCompany.id}`} companyId={activeCompany.id} />}
            </div>
          )}
          <Link
            href="/client/documents"
            className={`group ${view.documents || view.invoices || view.bank ? '' : 'mt-auto '}flex items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/10 transition-colors hover:bg-white/[0.1]`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[oklch(0.70_0.14_166)] to-[oklch(0.55_0.12_190)] text-white">
              <FolderOpen className="h-4 w-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-semibold text-white">Moje dokumenty</span>
              <span className="truncate text-xs text-white/60">Wszystkie przesłane pliki</span>
            </span>
            <ChevronRight className="ml-auto h-4 w-4 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
          </Link>
          <Link
            href="/client/documents?upload=1"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[oklch(0.25_0.08_262)] shadow-[0_8px_20px_-8px_oklch(0_0_0/0.5)] transition-all hover:-translate-y-px hover:bg-white/95"
          >
            <Upload className="h-4 w-4" />
            Dodaj dokument
          </Link>
        </div>
      </div>
    </section>
  )
}
