/**
 * Prognoza gotówki MiSKi (etap 6) – część bez bazy: dzień po dniu na 30/60/90 dni.
 * Start = saldo rachunków; wpływy = niezapłacone faktury sprzedaży w dniu terminu; wydatki = zakupy do zapłaty
 * i podatki/składki w dniu terminu oraz stałe wydatki bez faktur (średnia z 3 mies., rozłożona równo).
 * Dwa warianty: „ostrożny” (zaległe należności nie wpłyną) i „optymistyczny” (zaległe wpłyną w ciągu 14 dni).
 * Tylko waluta główna wersji (pozostałe pomijane z adnotacją). Plik identyczny w PL, SK i UA.
 */

import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'

export interface CashItem {
  date: string | null
  amount: number
  label: string
}

export interface CashInput {
  today: string
  start: number
  startNote: string
  receivables: CashItem[]
  payables: CashItem[]
  taxes: CashItem[]
  /** średnie miesięczne wydatki z rachunku niepołączone z fakturami (wypłaty, ZUS, czynsz…) */
  monthlyFixedOut: number
  /** średnie miesięczne wpływy niepołączone z fakturami */
  monthlyOtherIn: number
}

export interface CashHorizon {
  days: number
  end: string
  inflows: number
  outflows: number
  endCautious: number
  endOptimistic: number
  low: { date: string; amount: number }
}

export const OVERDUE_GRACE_DAYS = 14
export const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

/** Na który dzień przypada pozycja: przeterminowana = dziś (wydatek) albo dziś + 14 (wpływ optymistycznie). */
function dayOf(it: CashItem, today: string, overdueShift: number): string {
  if (!it.date) return addDays(today, overdueShift)
  return it.date < today ? addDays(today, overdueShift) : it.date
}

export function forecast(input: CashInput, horizons: number[] = [30, 60, 90]): CashHorizon[] {
  const max = Math.max(...horizons)
  const days: string[] = Array.from({ length: max }, (_, i) => addDays(input.today, i))
  const flow = (items: CashItem[], shift: number, skipOverdue: boolean) => {
    const m = new Map<string, number>()
    for (const it of items) {
      if (skipOverdue && (!it.date || it.date < input.today)) continue
      const d = dayOf(it, input.today, shift)
      m.set(d, (m.get(d) ?? 0) + it.amount)
    }
    return m
  }
  const inCautious = flow(input.receivables, 0, true)
  const inOptimistic = flow(input.receivables, OVERDUE_GRACE_DAYS, false)
  const out = flow([...input.payables, ...input.taxes], 0, false)
  const fixedOutDaily = input.monthlyFixedOut / 30
  const otherInDaily = input.monthlyOtherIn / 30

  return horizons.map(h => {
    let cautious = input.start
    let optimistic = input.start
    let inflows = 0
    let outflows = 0
    let low = { date: input.today, amount: input.start }
    for (let i = 0; i < h; i++) {
      const d = days[i]
      const o = (out.get(d) ?? 0) + fixedOutDaily
      cautious += (inCautious.get(d) ?? 0) + otherInDaily - o
      optimistic += (inOptimistic.get(d) ?? 0) + otherInDaily - o
      inflows += (inOptimistic.get(d) ?? 0) + otherInDaily
      outflows += o
      if (cautious < low.amount) low = { date: d, amount: cautious }
    }
    return {
      days: h,
      end: days[h - 1],
      inflows: round2(inflows),
      outflows: round2(outflows),
      endCautious: round2(cautious),
      endOptimistic: round2(optimistic),
      low: { date: low.date, amount: round2(low.amount) },
    }
  })
}

/** Średnia miesięczna z operacji z ostatnich `days` dni (kwoty dodatnie). */
export function monthlyAverage(amounts: number[], days = 90): number {
  const sum = amounts.reduce((s, a) => s + Math.abs(a), 0)
  return round2((sum / days) * 30)
}

const fmt = (n: number, cur: string) => `${Math.round(n).toLocaleString(APP_LOCALE).replace(/ /g, ' ')} ${cur}`

/** Tekst dla modelu (po polsku – MiSKa odpowiada w języku wersji). */
export function forecastText(input: CashInput, res: CashHorizon[], currency: string, notes: string[] = []): string {
  const overdue = input.receivables.filter(r => !r.date || r.date < input.today)
  const sumOf = (l: CashItem[]) => l.reduce((s, x) => s + x.amount, 0)
  const top = (l: CashItem[], n = 3) =>
    [...l]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, n)
      .map(x => `${x.label} ${fmt(x.amount, currency)}${x.date ? ` (${x.date})` : ''}`)
      .join('; ')
  return [
    `Prognoza gotówki od ${input.today} (waluta ${currency}). Saldo startowe: ${fmt(input.start, currency)} – ${input.startNote}.`,
    ...res.map(
      h =>
        `- ${h.days} dni (do ${h.end}): wpływy ok. ${fmt(h.inflows, currency)}, wydatki ok. ${fmt(h.outflows, currency)}; saldo na koniec ${fmt(h.endCautious, currency)} (ostrożnie) – ${fmt(h.endOptimistic, currency)} (gdy wpłyną zaległe należności); najniżej ${fmt(h.low.amount, currency)} dnia ${h.low.date}${h.low.amount < 0 ? ' – BRAK GOTÓWKI' : ''}.`,
    ),
    `Założenia: należności w terminie płatności (${input.receivables.length} faktur, ${fmt(sumOf(input.receivables), currency)}${overdue.length ? `, w tym zaległe ${overdue.length} na ${fmt(sumOf(overdue), currency)} – w wariancie ostrożnym nie wpływają` : ''}); zakupy do zapłaty ${input.payables.length} na ${fmt(sumOf(input.payables), currency)}; podatki i składki ${fmt(sumOf(input.taxes), currency)}; stałe wydatki bez faktur ok. ${fmt(input.monthlyFixedOut, currency)}/mies., inne wpływy ok. ${fmt(input.monthlyOtherIn, currency)}/mies. (średnia z 3 mies.).`,
    input.receivables.length ? `Największe należności: ${top(input.receivables)}.` : '',
    input.payables.length ? `Największe płatności: ${top(input.payables)}.` : '',
    ...notes,
    'Odpowiadając: podaj saldo za 30 dni (zakres ostrożnie–optymistycznie), najniższy punkt i jedną radę (np. ponaglić największego dłużnika, przesunąć płatność). Zaznacz, że to szacunek.',
  ]
    .filter(Boolean)
    .join('\n')
}
