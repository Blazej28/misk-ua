'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PreviousCompanyButton } from '@/components/nav/previous-company'
import { DUE_LABEL, left, plDate, pln } from '@/components/client-dashboard/client-dashboard-model'
import type { ClientDashboardState } from '@/components/client-dashboard/use-client-dashboard'
import { buildDecisions, evidenceOf, TOP_DECISIONS, type Decision, type DecisionDetail } from '@/lib/client/decisions'
import {
  SALES_OVERDUE_HREF,
  SALES_UNPAID_HREF,
  splitTaxDue,
  uncheckedSources,
  type TodayInput,
} from '@/lib/client/today'
import { APP_LOCALE } from '@/lib/country'
import { monthLabel, monthLabelLower, shiftMonth } from '@/lib/months'
import { cn } from '@/lib/utils'
import { useFirmToday, type FirmTodaySources } from './use-firm-today'

const localToday = () => new Date().toLocaleDateString('sv-SE')
const FAILED = 'Nie udało się potwierdzić'
const countOf = (v: unknown[] | null | undefined) => (v ? v.length : (v as null | undefined))

function toInput(s: FirmTodaySources, due: ClientDashboardState['dueRows'] | null | undefined): TodayInput {
  return {
    missingDocs: countOf(s.missing),
    ksefQuestions: countOf(s.questions),
    bankStatements: s.statements,
    purchasesOverdue: s.purchases ? s.purchases.overdueCount : (s.purchases as null | undefined),
    receivablesOverdue: s.receivables ? s.receivables.overdueCount : (s.receivables as null | undefined),
    cashGap: s.cashGap,
    taxDueDates: due ? openTaxes(due).map(r => r.due_date ?? null) : due,
  }
}
const openTaxes = (due: ClientDashboardState['dueRows']) => due.filter(r => left(r) > 0.005 && !r.client_paid_at)

function toDetails(
  s: FirmTodaySources,
  due: ClientDashboardState['dueRows'] | null | undefined,
  today: string,
): Partial<Record<Decision['key'], DecisionDetail>> {
  const taxes = splitTaxDue(due ? openTaxes(due) : [], today)
  const tax = (rows: typeof taxes.late): DecisionDetail => ({
    due: rows.map(r => r.due_date).sort()[0],
    amount: Math.round(rows.reduce((sum, r) => sum + left(r), 0) * 100) / 100,
    evidence: rows
      .slice(0, 3)
      .map(r => `${DUE_LABEL[r.tax_type] ?? r.tax_type} za ${monthLabelLower(r.month)}`)
      .join(', '),
  })
  const lateBuy = (s.purchases?.invoices ?? []).filter(i => i.overdue)
  const lateSale = (s.receivables?.items ?? []).filter(i => i.overdue)
  return {
    taxes: tax(taxes.late),
    'taxes-soon': tax(taxes.soon),
    purchases: {
      due: lateBuy[0]?.due_date,
      amount: s.purchases?.overdueTotal,
      evidence: evidenceOf([lateBuy[0]?.number, lateBuy[0]?.seller], lateBuy.length),
    },
    receivables: {
      due: lateSale[0]?.due_date,
      amount: s.receivables?.overdueTotal,
      evidence: evidenceOf([lateSale[0]?.number, lateSale[0]?.buyer], lateSale.length),
    },
    docs: { evidence: evidenceOf([s.missing?.[0]?.description], s.missing?.length ?? 0) },
    ksef: {
      evidence: evidenceOf([s.questions?.[0]?.invoice_number, s.questions?.[0]?.seller_name], s.questions?.length ?? 0),
    },
  }
}

function DecisionRow({ d, today }: { d: Decision; today: string }) {
  const late = !!d.due && d.due < today
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 sm:flex-nowrap">
      <span
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
          d.urgent ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-primary/10 text-primary',
        )}
        aria-hidden
      >
        {d.urgent ? <AlertTriangle className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium leading-snug text-foreground">
          {d.urgent && <span className="mr-1.5 text-red-700 dark:text-red-300">Pilne:</span>}
          {d.text}
        </p>
        <p className="line-clamp-2 text-[13px] text-muted-foreground" title={d.evidence}>
          {d.due && (
            <span className={late ? 'font-medium text-red-700 dark:text-red-300' : ''}>
              {late ? 'termin minął' : 'termin'} {plDate(d.due)}
              {d.evidence ? ' · ' : ''}
            </span>
          )}
          {d.evidence}
        </p>
      </div>
      {!!d.amount && (
        <span className="whitespace-nowrap font-semibold tabular-nums text-foreground max-sm:pl-[3.25rem]">
          {pln(d.amount)}
        </span>
      )}
      <Button asChild size="sm" variant={d.urgent ? 'default' : 'outline'} className="min-h-10 max-sm:ml-auto">
        <Link href={d.href}>
          {d.action} <ArrowRight className="ml-1 h-4 w-4" />
        </Link>
      </Button>
    </li>
  )
}

/** Kwota z jednym źródłem i linkiem do tych samych pozycji; bez danych napis zamiast zera. */
function Amount({
  label,
  href,
  state,
  value,
  note,
  tone,
}: {
  label: string
  href: string
  state: 'loading' | 'failed' | 'ok'
  value?: string
  note?: ReactNode
  tone?: 'late'
}) {
  return (
    <Link
      href={href}
      className="group flex min-w-0 flex-col rounded-2xl border bg-card px-4 py-3 transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-start justify-between gap-2 text-[13px] font-medium leading-tight text-muted-foreground">
        {label}
        <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
      </span>
      <span
        className={cn(
          'mt-1 break-words font-bold tabular-nums leading-tight',
          state === 'ok' ? 'text-xl' : 'text-sm font-medium',
          state === 'failed' && 'text-amber-800 dark:text-amber-200',
          state === 'ok' && tone === 'late' && 'text-red-700 dark:text-red-300',
        )}
      >
        {state === 'loading' ? 'Wczytujemy…' : state === 'failed' ? FAILED : value}
      </span>
      {state === 'ok' && note && <span className="mt-0.5 text-xs leading-snug text-muted-foreground">{note}</span>}
    </Link>
  )
}

const invoices = (n: number) => {
  const d = n % 10
  const t = n % 100
  return `${n} ${n === 1 ? 'faktura' : d >= 2 && d <= 4 && (t < 12 || t > 14) ? 'faktury' : 'faktur'}`
}

/** Nowy układ, ekran „Dziś” firmy: najpierw sprawy do decyzji, potem pieniądze i podatki, każda liczba z linkiem do źródła. */
export function FirmToday({ a }: { a: ClientDashboardState }) {
  const { activeCompany, view, data, error, month, setMonth, isCurrent, estRows, dueTotal, dueRows, taxes } = a
  const { sources: s, checkedAt, load } = useFirmToday(activeCompany!.id, view)
  const [all, setAll] = useState(false)
  if (!activeCompany) return null

  const today = localToday()
  const due = !view.finance ? undefined : error ? null : data?.due
  const waiting = !s || (view.finance && !error && !data)
  const input = s && toInput(s, due)
  const decisions = !waiting && input ? buildDecisions(input, toDetails(s, due, today), today) : []
  const unchecked = !waiting && input ? uncheckedSources(input) : []
  if (!waiting && s?.money === null) unchecked.push('rachunki bankowe')
  if (!waiting && error) unchecked.push('sprzedaż i koszty miesiąca')
  const refresh = () => {
    void load()
    void a.load()
  }
  const shown = all ? decisions : decisions.slice(0, TOP_DECISIONS)

  const stateOf = (v: unknown): 'loading' | 'failed' | 'ok' => (!s ? 'loading' : v === null ? 'failed' : 'ok')
  const monthState = error ? 'failed' : data ? 'ok' : 'loading'
  const money = s?.money
  const counted = money ? money.accounts.length - money.withoutBalance : 0
  const rec = s?.receivables
  const noDue = rec?.items.filter(i => !i.due_date).length ?? 0

  // Podatki: osobno kwoty zatwierdzone przez księgową i szacunek programu dla tych, których jeszcze nie przysłała
  const wide = view.invoices && view.documents
  const estimates: string[] = []
  if (data && wide) {
    const vat = Math.round((data.sales.vat - data.purchases.vat) * 100) / 100
    if (activeCompany.vat_payer !== false && !taxes.find(t => t.key === 'vat')?.set && vat > 0)
      estimates.push(`VAT ${pln(vat)}`)
    const it = data.incomeTax
    const own = (taxes.find(t => t.key === 'pit')?.rows ?? []).some(r => r.tax_type !== 'PIT4')
    if (it && !it.missing && it.base !== 'none' && !own) estimates.push(`${it.label} ${pln(it.tax)}`)
  }
  for (const r of estRows) estimates.push(`${DUE_LABEL[r.tax_type] ?? r.tax_type} ${pln(r.amount)}`)
  const result = data && wide ? Math.round((data.sales.net - data.purchases.net) * 100) / 100 : null

  return (
    <div className="space-y-4" data-today="firm">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 xl:pr-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Dziś</h1>
          <p className="line-clamp-2 text-sm font-medium text-foreground" title={activeCompany.name}>
            {activeCompany.name}
          </p>
          <p className="text-[13px] text-muted-foreground" aria-live="polite">
            {activeCompany.nip ? `NIP ${activeCompany.nip} · ` : ''}
            {waiting || !checkedAt
              ? 'sprawdzamy dane…'
              : `sprawdzono o ${checkedAt.toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit' })}${unchecked.length ? ', nie wszystkie źródła' : ', wszystkie źródła'}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PreviousCompanyButton className="md:hidden" />
          <div className="inline-flex items-center rounded-lg border bg-card">
            <button
              type="button"
              onClick={() => setMonth(m => shiftMonth(m, -1))}
              aria-label="Poprzedni miesiąc"
              className="flex h-10 w-10 items-center justify-center rounded-l-lg hover:bg-muted"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[8.5rem] text-center text-sm font-semibold">{monthLabel(month)}</span>
            <button
              type="button"
              onClick={() => setMonth(m => shiftMonth(m, 1))}
              disabled={isCurrent}
              aria-label="Następny miesiąc"
              className="flex h-10 w-10 items-center justify-center rounded-r-lg hover:bg-muted disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <Button variant="outline" size="icon" className="h-10 w-10" onClick={refresh} title="Odśwież">
            <RefreshCw className={cn('h-4 w-4', waiting && 'animate-spin motion-reduce:animate-none')} />
            <span className="sr-only">Odśwież</span>
          </Button>
        </div>
      </header>

      <section
        aria-labelledby="decyzje"
        data-tour="today-decisions"
        className="rounded-2xl border bg-card px-4 py-3 shadow-sm sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="decyzje" className="font-semibold">
            Do decyzji{decisions.length ? ` (${decisions.length})` : ''}
          </h2>
          {decisions.length > TOP_DECISIONS && (
            <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(v => !v)}>
              {all ? 'Pokaż najważniejsze' : `Wszystkie sprawy (${decisions.length})`}
            </Button>
          )}
        </div>
        {waiting ? (
          <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> Sprawdzamy, co wymaga
            decyzji…
          </p>
        ) : (
          <>
            {shown.length > 0 && (
              <ul className="divide-y">
                {shown.map(d => (
                  <DecisionRow key={d.key} d={d} today={today} />
                ))}
              </ul>
            )}
            {unchecked.length > 0 && (
              <div
                role="status"
                className="my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200"
              >
                <span>
                  {FAILED}: <span>{unchecked.join(', ')}</span>. Może tu brakować spraw.
                </span>
                <Button size="sm" variant="outline" onClick={refresh}>
                  Spróbuj ponownie
                </Button>
              </div>
            )}
            {!decisions.length && !unchecked.length && (
              <p className="flex items-center gap-2 py-3 text-sm text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> Nic nie czeka na Twoją decyzję. Sprawdziliśmy
                wszystkie źródła.
              </p>
            )}
          </>
        )}
      </section>

      <section
        aria-label="Pieniądze"
        data-tour="today-money"
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3"
      >
        {view.bank && money !== undefined && (
          <Amount
            label="Pieniądze na rachunkach"
            href="/invoices/bank/accounts"
            state={stateOf(money)}
            value={counted ? pln(money!.totalPln) : 'Brak salda'}
            note={
              money && (
                <>
                  {counted
                    ? `${counted} z ${money.accounts.length} rachunków${money.oldest ? `, stan na ${plDate(money.oldest)}` : ''}`
                    : 'Połącz bank albo wgraj wyciąg'}
                  {money.foreign.map(f => ` · ${pln(f.amount, f.currency)}`).join('')}
                </>
              )
            }
          />
        )}
        {view.invoices && rec !== undefined && (
          <>
            <Amount
              label="Klienci po terminie"
              href={SALES_OVERDUE_HREF}
              state={stateOf(rec)}
              value={rec ? pln(rec.overdueTotal) : ''}
              note={
                rec &&
                [
                  rec.overdueCount ? `${invoices(rec.overdueCount)}, brutto` : noDue ? '' : 'nikt nie zalega',
                  // Bez terminu nie wiadomo, czy faktura jest zaległa: mówimy to zamiast „nikt nie zalega”
                  noDue ? `${invoices(noDue)} bez terminu, nie wiemy, czy zaległe` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              }
              tone={rec?.overdueCount ? 'late' : undefined}
            />
            <Amount
              label="Wszystkie należności"
              href={SALES_UNPAID_HREF}
              state={stateOf(rec)}
              value={rec ? pln(rec.total) : ''}
              note={
                rec &&
                `${invoices(rec.count)}, brutto, razem z zaległymi${rec.withoutRate ? ` · ${rec.withoutRate} w walucie bez kursu` : ''}`
              }
            />
          </>
        )}
        {wide && (
          <Amount
            label={`Wynik z faktur, ${monthLabelLower(month)}`}
            href="#miesiac"
            state={monthState}
            value={result === null ? '' : pln(result)}
            note="sprzedaż minus koszty netto, przed podatkami. To nie jest stan konta"
          />
        )}
        {view.finance && (
          <Amount
            label="Podatki i ZUS do zapłaty"
            href="#do-zaplaty"
            state={monthState}
            value={dueRows.length ? pln(dueTotal) : 'Brak kwot od księgowej'}
            note={
              <>
                {dueRows.length > 0 && 'potwierdzone przez księgową'}
                {estimates.length > 0 && (
                  <span className="block">
                    Szacunek programu za {monthLabelLower(month)}: {estimates.join(', ')}
                  </span>
                )}
              </>
            }
          />
        )}
      </section>
    </div>
  )
}
