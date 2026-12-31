/**
 * Podsumowanie miesiąca dla klienta (Rozliczenie miesiąca → „Podsumowanie dla klienta”):
 * wynik, podatki i ZUS do zapłaty z terminami, czego jeszcze brakuje. Jedna strona do druku (PDF) i wiadomość.
 */
import { APP_LOCALE, CURRENCY_SYMBOL } from '@/lib/country'

export interface SummaryTotals {
  revenue: number
  costs: number
  income: number
  vat_to_pay: number
  income_tax: number
  income_tax_label: string
}

export interface SummaryObligation {
  tax_type: string
  amount: number
  paid_amount: number
  due_date: string
  account_number: string | null
  paid: boolean
}

export interface SummaryInput {
  companyName: string
  month: string
  monthLabel: string
  totals: SummaryTotals | null
  obligations: SummaryObligation[]
  missing: { description: string; amount: number | null }[]
  closed: boolean
  /** Pieniądze na rachunkach PLN (null = osoba nie widzi salda albo brak danych) */
  cash?: { total: number; at: string | null } | null
  /** Niezapłacone faktury sprzedaży wystawione w MiSK (null = brak danych) */
  receivables?: { total: number; count: number; overdueTotal: number; overdueCount: number } | null
}

const TAX_NAME: Record<string, string> = {
  VAT: 'VAT',
  PIT: 'Zaliczka na podatek dochodowy (PIT)',
  PIT4: 'PIT-4 (podatek od wynagrodzeń)',
  CIT: 'CIT',
  ZUS: 'ZUS',
  ZUS_SPOLKA: 'ZUS wspólników',
  PPK: 'PPK',
  FEE: 'Faktura biura',
  OTHER: 'Inne',
}

export const money = (n: number) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${CURRENCY_SYMBOL}`
const date = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

export interface SummaryLine {
  label: string
  value: string
  note?: string
}

export function summarySections(s: SummaryInput) {
  const result: SummaryLine[] = s.totals
    ? [
        { label: 'Przychód', value: money(s.totals.revenue) },
        { label: 'Koszty', value: money(s.totals.costs) },
        { label: s.totals.income >= 0 ? 'Dochód' : 'Strata', value: money(Math.abs(s.totals.income)) },
      ]
    : []
  const toPay = s.obligations
    .filter(o => !o.paid && o.amount - (o.paid_amount || 0) > 0.005)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .map(o => ({
      label: TAX_NAME[o.tax_type] ?? o.tax_type,
      value: money(o.amount - (o.paid_amount || 0)),
      note: `termin ${date(o.due_date)}${o.account_number ? ` · rachunek ${o.account_number}` : ''}`,
    }))
  const paid = s.obligations
    .filter(o => o.paid || o.amount - (o.paid_amount || 0) <= 0.005)
    .map(o => ({ label: TAX_NAME[o.tax_type] ?? o.tax_type, value: money(o.amount), note: 'zapłacone' }))
  const total = s.obligations
    .filter(o => !o.paid)
    .reduce((sum, o) => sum + Math.max(0, o.amount - (o.paid_amount || 0)), 0)
  return { result, toPay, paid, total }
}

/** Temat i treść wiadomości (Wiadomości + e-mail). */
export function summaryMessage(s: SummaryInput, printUrl: string) {
  const { result, toPay, paid, total } = summarySections(s)
  const lines: string[] = [
    `Dzień dobry,`,
    ``,
    `przesyłamy podsumowanie miesiąca ${s.monthLabel} dla firmy ${s.companyName}.`,
  ]
  const owner = ownerReport(s)
  lines.push('', 'W skrócie:')
  for (const n of owner.numbers) lines.push(`• ${n.label}: ${n.value}${n.note ? ` (${n.note})` : ''}`)
  lines.push(`Rada: ${owner.advice}`)
  if (result.length) {
    lines.push('', 'Wynik miesiąca:')
    for (const r of result) lines.push(`• ${r.label}: ${r.value}`)
  }
  if (toPay.length) {
    lines.push('', `Do zapłaty (razem ${money(total)}):`)
    for (const r of toPay) lines.push(`• ${r.label}: ${r.value} – ${r.note}`)
  } else if (s.obligations.length) {
    lines.push('', 'Wszystkie podatki i składki za ten miesiąc są zapłacone. Dziękujemy!')
  }
  if (paid.length && toPay.length) lines.push('', `Już zapłacone: ${paid.map(p => p.label).join(', ')}.`)
  if (s.missing.length) {
    lines.push('', `Czego jeszcze brakuje (${s.missing.length}):`)
    for (const m of s.missing.slice(0, 15))
      lines.push(`• ${m.description}${m.amount != null ? ` (${money(m.amount)})` : ''}`)
    if (s.missing.length > 15) lines.push(`• … i ${s.missing.length - 15} więcej – pełna lista na Panelu klienta`)
  }
  lines.push('', `Podsumowanie do wydruku lub zapisania jako PDF: ${printUrl}`)
  if (!s.closed)
    lines.push('', 'Miesiąc nie jest jeszcze zamknięty – kwoty mogą się zmienić, gdy dojdą brakujące dokumenty.')
  return { subject: `Podsumowanie miesiąca: ${s.monthLabel}`, body: lines.join('\n') }
}

export interface OwnerNumber {
  key: 'result' | 'taxes' | 'cash' | 'receivables'
  label: string
  value: string
  note?: string
  tone: 'ok' | 'warn' | 'neutral'
}

const plural = (k: number, one: string, few: string, many: string) => {
  const m10 = k % 10
  const m100 = k % 100
  return k === 1 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}

/**
 * Raport właściciela w skrócie: 4 liczby (wynik, podatki i ZUS do zapłaty, pieniądze na rachunkach, należności)
 * i jedna rada. Rada wynika z reguł (bez AI): najpierw brak pieniędzy na podatki, potem zaległości klientów,
 * braki dokumentów, strata; inaczej „wszystko w porządku”.
 */
export function ownerReport(s: SummaryInput): { numbers: OwnerNumber[]; advice: string } {
  const { toPay, total } = summarySections(s)
  const firstDue = s.obligations
    .filter(o => !o.paid && o.amount - (o.paid_amount || 0) > 0.005)
    .map(o => o.due_date)
    .sort()[0]
  const numbers: OwnerNumber[] = []
  if (s.totals)
    numbers.push({
      key: 'result',
      label: s.totals.income >= 0 ? 'Dochód miesiąca' : 'Strata miesiąca',
      value: money(Math.abs(s.totals.income)),
      note: `przychód ${money(s.totals.revenue)}`,
      tone: s.totals.income >= 0 ? 'ok' : 'warn',
    })
  numbers.push({
    key: 'taxes',
    label: 'Podatki i ZUS do zapłaty',
    value: money(total),
    note: firstDue
      ? `najbliższy termin ${date(firstDue)}`
      : s.obligations.length
        ? 'wszystko zapłacone'
        : 'kwoty jeszcze niewpisane',
    tone: toPay.length || !s.obligations.length ? 'neutral' : 'ok',
  })
  if (s.cash)
    numbers.push({
      key: 'cash',
      label: 'Pieniądze na rachunkach',
      value: money(s.cash.total),
      note: s.cash.at ? `stan na ${date(s.cash.at)}` : undefined,
      tone: s.cash.total + 0.005 < total ? 'warn' : 'neutral',
    })
  if (s.receivables)
    numbers.push({
      key: 'receivables',
      label: 'Klienci są Ci winni',
      value: money(s.receivables.total),
      note: s.receivables.overdueCount
        ? `w tym po terminie ${money(s.receivables.overdueTotal)}`
        : s.receivables.count
          ? 'nic po terminie'
          : 'wszystkie faktury zapłacone',
      tone: s.receivables.overdueCount ? 'warn' : 'neutral',
    })

  let advice = 'Wszystko w porządku – w tym miesiącu nic nie wymaga Twojej uwagi.'
  const r = s.receivables
  if (s.cash && toPay.length && s.cash.total + 0.005 < total)
    advice = `Na rachunkach jest ${money(s.cash.total)}, a podatki i ZUS do zapłaty to ${money(total)}${
      firstDue ? ` (najbliższy termin ${date(firstDue)})` : ''
    }. Zaplanuj wpływy albo porozmawiaj z księgową o terminach.`
  else if (r && r.overdueCount)
    advice = `Klienci zalegają z ${money(r.overdueTotal)} (${r.overdueCount} ${plural(
      r.overdueCount,
      'faktura',
      'faktury',
      'faktur',
    )} po terminie). Wyślij przypomnienie o zapłacie: Sprzedaż → Rozrachunki i windykacja.`
  else if (s.missing.length)
    advice = `Dośli ${s.missing.length} ${plural(
      s.missing.length,
      'brakujący dokument',
      'brakujące dokumenty',
      'brakujących dokumentów',
    )} – wtedy księgowa zamknie miesiąc, a kwoty się nie zmienią.`
  else if (s.totals && s.totals.income < 0)
    advice = `Miesiąc na minusie: koszty były wyższe od przychodu o ${money(Math.abs(s.totals.income))}. Sprawdź, czy to jednorazowe wydatki.`
  return { numbers, advice }
}
