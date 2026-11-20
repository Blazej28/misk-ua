/**
 * Numeracja faktur według wzoru z ustawień firmy.
 * Znaczniki: {NR} numer kolejny, {NR3} numer z zerami do 3 cyfr (też {NR2}, {NR4}),
 * {DD} dzień, {MM} miesiąc, {RRRR} rok, {RR} rok dwucyfrowo.
 */

export type NumberReset = 'monthly' | 'yearly' | 'never'

export const DEFAULT_NUMBER_PATTERN = '{NR}/{MM}/{RRRR}'
export const DEFAULT_CORRECTION_PATTERN = 'KOR/{NR}/{MM}/{RRRR}'
export const DEFAULT_PROFORMA_PATTERN = 'PRO/{NR}/{MM}/{RRRR}'

export function numberPeriod(issueDate: string, reset: NumberReset): string {
  const [y, m] = issueDate.slice(0, 10).split('-')
  if (reset === 'monthly') return `${y}-${m}`
  if (reset === 'yearly') return y
  return 'all'
}

export function formatInvoiceNumber(pattern: string, seq: number, issueDate: string): string {
  const [y, m, d] = issueDate.slice(0, 10).split('-')
  return (pattern || DEFAULT_NUMBER_PATTERN)
    .replace(/\{NR(\d)?\}/g, (_, w) => (w ? String(seq).padStart(Number(w), '0') : String(seq)))
    .replace(/\{RRRR\}/g, y)
    .replace(/\{RR\}/g, y.slice(2))
    .replace(/\{MM\}/g, m)
    .replace(/\{DD\}/g, d)
}

/** Czy wzór jest poprawny (musi mieć {NR}; okres numeracji musi być we wzorze, żeby numery się nie powtarzały). */
export function validateNumberPattern(pattern: string, reset: NumberReset): string | null {
  if (!pattern || !/\{NR\d?\}/.test(pattern)) return 'Wzór musi zawierać {NR} (numer kolejny).'
  if (pattern.length > 60) return 'Wzór jest za długi.'
  if (reset === 'monthly' && !(/\{MM\}/.test(pattern) && /\{RR(RR)?\}/.test(pattern)))
    return 'Przy numeracji od nowa co miesiąc wzór musi zawierać {MM} i {RRRR}.'
  if (reset === 'yearly' && !/\{RR(RR)?\}/.test(pattern)) return 'Przy numeracji od nowa co rok wzór musi zawierać {RRRR}.'
  return null
}
