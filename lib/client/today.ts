/**
 * Panel klienta → „Do zrobienia dziś”: jedna krótka lista tego, czym właściciel powinien się dziś zająć.
 * Zbiera liczniki z istniejących ekranów (prośby księgowej, pytania KSeF, podatki/ZUS do zapłaty,
 * faktury kosztowe po terminie, klienci zalegający z zapłatą) i linkuje do listy z tą samą liczbą pozycji.
 */

import { cashGapItem, type CashGap } from './cash-gap'

/** Licznik: liczba = sprawdzone, null = nie udało się sprawdzić, undefined = nie dotyczy (brak uprawnienia). */
export type Checked<T = number> = T | null | undefined

export type TodayInput = {
  /** Otwarte prośby księgowej o dokumenty (Lista braków) */
  missingDocs: Checked
  /** Rachunki bez wgranego wyciągu z banku za poprzedni miesiąc (od 2. dnia miesiąca) */
  bankStatements?: Checked
  /** Pytania księgowej o faktury z KSeF */
  ksefQuestions: Checked
  /** Podatki i ZUS wysłane przez księgową, niezapłacone: termin płatności każdej pozycji */
  taxDueDates: Checked<(string | null)[]>
  /** Faktury kosztowe po terminie płatności */
  purchasesOverdue: Checked
  /** Faktury sprzedaży nieopłacone przez klientów po terminie */
  receivablesOverdue: Checked
  /** Czy starczy pieniędzy na najbliższe płatności (lib/client/cash-gap.ts) */
  cashGap?: Checked<CashGap>
}

export type TodayItem = {
  key: 'docs' | 'statements' | 'ksef' | 'taxes' | 'taxes-soon' | 'purchases' | 'receivables' | 'cash'
  text: string
  href: string
  /** Pilne (po terminie albo termin dziś) – na górze i na czerwono */
  urgent: boolean
  /** Dodatkowe wyjaśnienie pod tekstem */
  hint?: string
}

/** Ile dni do podatku/ZUS uznajemy za „na dziś” (termin w ciągu tygodnia). */
export const TAX_SOON_DAYS = 7

/** „Czego od Ciebie potrzebujemy”: każda sekcja ma własną kotwicę, link prowadzi od razu do niej. */
export const NEEDS_ANCHOR = {
  late: 'po-terminie',
  soon: 'wkrotce',
  docs: 'dokumenty',
  statements: 'wyciagi',
  ksef: 'ksef',
} as const
const needs = (a: keyof typeof NEEDS_ANCHOR) => `/client/potrzebujemy#${NEEDS_ANCHOR[a]}`
export const PURCHASES_OVERDUE_HREF = '/invoices?tab=purchases&po_terminie=1&m=all'
export const ACCOUNTS_HREF = '/invoices/bank/accounts'
export const SALES_UNPAID_HREF = '/invoices?tab=sales&unpaid=1&m=all'
export const SALES_OVERDUE_HREF = '/invoices?tab=sales&po_terminie=1&m=all'

const plural = (n: number, one: string, few: string, many: string) => {
  const d = n % 10
  const t = n % 100
  if (d === 1 && t !== 11) return one
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many
}

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Podatki i składki do zapłaty: po terminie, w ciągu 7 dni, później (także bez terminu). */
export function splitTaxDue<R extends { due_date?: string | null }>(rows: R[], today: string) {
  const limit = addDays(today, TAX_SOON_DAYS)
  return {
    late: rows.filter(r => !!r.due_date && r.due_date < today),
    soon: rows.filter(r => !!r.due_date && r.due_date >= today && r.due_date <= limit),
    later: rows.filter(r => !r.due_date || r.due_date > limit),
  }
}

const SOURCES: [keyof TodayInput, string][] = [
  ['taxDueDates', 'податки і внески'],
  ['purchasesOverdue', 'рахунки постачальників'],
  ['missingDocs', 'запити бухгалтера'],
  ['bankStatements', 'банківські виписки'],
  ['ksefQuestions', 'запитання про рахунки'],
  ['receivablesOverdue', 'борги клієнтів'],
  ['cashGap', 'чи вистачить грошей на платежі'],
]
/** Czego nie udało się sprawdzić. Dopóki lista nie jest pusta, nie wolno napisać „nic pilnego”. */
export const uncheckedSources = (input: TodayInput): string[] =>
  SOURCES.filter(([k]) => input[k] === null).map(([, label]) => label)

export function buildTodayItems(input: TodayInput, today: string): TodayItem[] {
  const items: TodayItem[] = []
  const taxes = splitTaxDue(
    (input.taxDueDates ?? []).map(due_date => ({ due_date })),
    today,
  )
  const gap = input.cashGap ? cashGapItem(input.cashGap, today) : null
  if (gap) items.push({ key: 'cash', text: gap.text, href: ACCOUNTS_HREF, urgent: gap.urgent, hint: gap.evidence })

  const payments = (n: number) => `${n} ${plural(n, 'платіж', 'платежі', 'платежів')} податку або внеску`

  if (taxes.late.length > 0)
    items.push({ key: 'taxes', text: `${payments(taxes.late.length)} прострочено`, href: needs('late'), urgent: true })
  if (taxes.soon.length > 0)
    items.push({
      key: 'taxes-soon',
      text: `${payments(taxes.soon.length)} протягом ${TAX_SOON_DAYS} днів`,
      href: needs('soon'),
      urgent: taxes.soon.some(r => r.due_date === today),
    })

  const purchases = input.purchasesOverdue ?? 0
  if (purchases > 0)
    items.push({
      key: 'purchases',
      text: `${purchases} ${plural(purchases, 'прострочений рахунок', 'прострочені рахунки', 'прострочених рахунків')} постачальників`,
      href: PURCHASES_OVERDUE_HREF,
      urgent: true,
    })

  const docs = input.missingDocs ?? 0
  if (docs > 0)
    items.push({
      key: 'docs',
      text: `Бухгалтер просить ${docs} ${plural(docs, 'документ', 'документи', 'документів')}`,
      href: needs('docs'),
      urgent: false,
    })

  const statements = input.bankStatements ?? 0
  if (statements > 0)
    items.push({
      key: 'statements',
      text: `Завантажте для бухгалтера ${statements} ${plural(statements, 'банківську виписку', 'банківські виписки', 'банківських виписок')}`,
      href: needs('statements'),
      urgent: false,
    })

  const questions = input.ksefQuestions ?? 0
  if (questions > 0)
    items.push({
      key: 'ksef',
      text: `${questions} ${plural(questions, 'запитання', 'запитання', 'запитань')} про рахунки`,
      href: needs('ksef'),
      urgent: false,
    })

  const receivables = input.receivablesOverdue ?? 0
  if (receivables > 0)
    items.push({
      key: 'receivables',
      text: `${receivables} ${plural(receivables, 'прострочений рахунок', 'прострочені рахунки', 'прострочених рахунків')} клієнтів – нагадайте про оплату`,
      href: SALES_OVERDUE_HREF,
      urgent: false,
    })

  return items.sort((a, b) => Number(b.urgent) - Number(a.urgent))
}
