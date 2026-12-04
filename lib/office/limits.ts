/**
 * Limity roczne firmy liczone od sprzedaży narastająco w roku (bez importów serwerowych):
 *  - zwolnienie podmiotowe z VAT (art. 113 ustawy o VAT): 240 000 zł od 2026 r. (wcześniej 200 000 zł),
 *  - ryczałt: przychody do 2 000 000 euro, żeby zostać na ryczałcie w kolejnym roku,
 *  - KPiR: przychody od 2 500 000 euro = pełne księgi rachunkowe od 1 stycznia kolejnego roku.
 * Euro przelicza się po średnim kursie NBP z pierwszego dnia roboczego października roku, w którym liczymy przychody.
 * Wartości są orientacyjne (sprzedaż netto z faktur i kasy fiskalnej; bez np. sprzedaży środków trwałych).
 */
import { accountingScope } from '@/lib/tax-forms'

/** Kurs EUR (NBP) z 1. dnia roboczego października danego roku. */
export const EUR_RATE_OCTOBER: Record<number, { rate: number; date: string }> = {
  2026: { rate: 4.377, date: '1.10.2026' },
}

export type LimitKey = 'vat' | 'ryczalt' | 'books'
export type LimitLevel = 'ok' | 'near' | 'over'

export interface LimitCheck {
  key: LimitKey
  label: string
  limit: number
  used: number
  pct: number
  projected: number
  level: LimitLevel
  /** Co się stanie po przekroczeniu */
  consequence: string
  /** Skąd limit (kurs euro, przepis) */
  basis: string
}

export interface LimitCompany {
  legal_form?: string | null
  tax_form?: string | null
  accounting_records?: string | null
  vat_payer?: boolean | null
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function vatExemptionLimit(year: number): number {
  return year >= 2026 ? 240_000 : 200_000
}

/** Kurs euro dla limitów liczonych od przychodów roku `year` (gdy nieznany: ostatni znany, estimated = true). */
export function eurRateFor(year: number): { rate: number; date: string; estimated: boolean } {
  const exact = EUR_RATE_OCTOBER[year]
  if (exact) return { ...exact, estimated: false }
  const years = Object.keys(EUR_RATE_OCTOBER).map(Number).sort((a, b) => a - b)
  const prev = years.filter(y => y <= year).pop() ?? years[0]
  return { ...EUR_RATE_OCTOBER[prev], estimated: true }
}

/** Ile dni roku minęło do `today` (dla prognozy na koniec roku). */
function yearProgress(year: number, today: string): number {
  const start = Date.UTC(year, 0, 1)
  const end = Date.UTC(year + 1, 0, 1)
  const t = Date.parse(today + 'T12:00:00Z')
  if (t >= end) return 1
  if (t <= start) return 0
  return (t - start) / (end - start)
}

export function levelFor(used: number, projected: number, limit: number): LimitLevel {
  if (used >= limit) return 'over'
  if (used >= limit * 0.8 || projected >= limit) return 'near'
  return 'ok'
}

/**
 * Limity, które dotyczą firmy, z wykorzystaniem w roku `year` na dzień `today` (YYYY-MM-DD).
 * revenue = sprzedaż netto w PLN od 1 stycznia.
 */
export function limitChecks(company: LimitCompany, revenue: number, year: number, today: string): LimitCheck[] {
  const scope = accountingScope(company)
  const progress = yearProgress(year, today)
  // Prognoza dopiero po miesiącu roku (wcześniej za mało danych)
  const projected = progress >= 1 ? revenue : progress > 1 / 12 ? r2(revenue / progress) : revenue
  const eur = eurRateFor(year)
  const rateTxt = `${eur.rate.toFixed(4).replace('.', ',')} zł (kurs NBP z ${eur.date}${eur.estimated ? ' – limit zmieni się po kursie z 1 października ' + year : ''})`
  const next = year + 1
  const out: LimitCheck[] = []
  const push = (key: LimitKey, label: string, limit: number, consequence: string, basis: string) =>
    out.push({ key, label, limit, used: r2(revenue), pct: limit > 0 ? Math.round((revenue / limit) * 1000) / 10 : 0, projected, level: levelFor(revenue, projected, limit), consequence, basis })

  if (company.vat_payer === false) {
    push(
      'vat',
      'Zwolnienie z VAT',
      vatExemptionLimit(year),
      'Przed przekroczeniem limitu trzeba złożyć VAT-R; VAT nalicza się już od sprzedaży, którą limit przekroczono. Gdy działalność ruszyła w trakcie roku, limit liczy się proporcjonalnie.',
      `art. 113 ustawy o VAT, ${vatExemptionLimit(year).toLocaleString('pl-PL')} zł w ${year} r.`,
    )
  }
  if (scope.known && scope.ryczalt) {
    push(
      'ryczalt',
      `Ryczałt w ${next} r.`,
      Math.round((2_000_000 * eur.rate) / 1000) * 1000,
      `Po przekroczeniu w ${next} r. ryczałt nie przysługuje – firma przechodzi na skalę albo podatek liniowy (wybór do 20. dnia miesiąca po pierwszym przychodzie w ${next} r.).`,
      `2 000 000 euro × ${rateTxt}`,
    )
  } else if (scope.known && scope.kpir) {
    push(
      'books',
      `KPiR w ${next} r.`,
      Math.round(2_500_000 * eur.rate),
      `Po przekroczeniu od 1 stycznia ${next} r. obowiązują pełne księgi rachunkowe (plan kont, polityka rachunkowości, bilans), a za ${next} r. JPK_KR_PD.`,
      `2 500 000 euro × ${rateTxt} (ustawa o rachunkowości)`,
    )
  }
  return out
}

export const LEVEL_LABEL: Record<LimitLevel, string> = { ok: 'w normie', near: 'blisko limitu', over: 'przekroczony' }
