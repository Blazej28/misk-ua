/**
 * Miesiąc księgowy faktury zakupowej (KPiR i rejestr VAT liczą zakupy po booking_date).
 * Reguła firmy: 'issue' = wg daty wystawienia (domyślnie), 'receipt' = wg daty otrzymania (przyjęcia w KSeF).
 */
export type PurchaseMonthRule = 'issue' | 'receipt'

export const PURCHASE_MONTH_RULES: { value: PurchaseMonthRule; label: string }[] = [
  { value: 'issue', label: 'wg daty wystawienia' },
  { value: 'receipt', label: 'wg daty otrzymania (KSeF)' },
]

const day = (d: string | null | undefined) => (d ? String(d).slice(0, 10) : null)

export function defaultBookingDate(
  rule: string | null | undefined,
  issueDate: string | null,
  acquisitionDate: string | null,
): string | null {
  if (rule === 'receipt') return day(acquisitionDate) ?? day(issueDate)
  return day(issueDate) ?? day(acquisitionDate)
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
export const isMonth = (m: unknown): m is string => typeof m === 'string' && MONTH_RE.test(m)

/**
 * Data księgowania po przeniesieniu do miesiąca: data wystawienia albo otrzymania, jeśli wypada w tym miesiącu,
 * a w przeciwnym razie pierwszy dzień miesiąca (późniejszy) albo ostatni (wcześniejszy niż faktura).
 */
export function bookingDateForMonth(month: string, issueDate: string | null, acquisitionDate: string | null): string {
  for (const d of [day(issueDate), day(acquisitionDate)]) if (d && d.slice(0, 7) === month) return d
  const ref = day(issueDate) ?? day(acquisitionDate)
  if (ref && month < ref.slice(0, 7)) {
    const [y, m] = month.split('-').map(Number)
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return `${month}-${String(last).padStart(2, '0')}`
  }
  return `${month}-01`
}

const MONTH_NAMES = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]

/** 'RRRR-MM' albo data → „listopad 2026”. */
export function monthLabelPl(d: string | null | undefined): string {
  if (!d) return '—'
  const [y, m] = String(d).slice(0, 7).split('-').map(Number)
  return MONTH_NAMES[m - 1] ? `${MONTH_NAMES[m - 1]} ${y}` : String(d).slice(0, 7)
}

/**
 * Data księgowania, gdy pole daty zostanie puste (ta sama reguła co serwer):
 * sprzedaż (Subject1) – data wystawienia; zakup – reguła „Miesiąc kosztu” firmy.
 */
export function ruleBookingDate(
  inv: { subject_type?: string | null; issue_date: string | null; acquisition_date: string | null },
  rule: string | null | undefined,
): string | null {
  if (inv.subject_type === 'Subject1') return day(inv.issue_date)
  return defaultBookingDate(rule, inv.issue_date, inv.acquisition_date)
}
