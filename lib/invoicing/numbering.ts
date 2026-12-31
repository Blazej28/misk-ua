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
  if (reset === 'yearly' && !/\{RR(RR)?\}/.test(pattern))
    return 'Przy numeracji od nowa co rok wzór musi zawierać {RRRR}.'
  return null
}

const plDay = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')

/** Najpóźniejsza faktura (po dacie wystawienia) spośród numerów pasujących do wyrażenia serii i okresu. */
export function latestInSequence(
  rows: { number: string | null; date: string | null }[],
  re: RegExp,
): { number: string; date: string } | null {
  let best: { number: string; date: string } | null = null
  for (const r of rows) {
    const n = r.number?.trim()
    const d = r.date?.slice(0, 10)
    if (!n || !d || !re.test(n)) continue
    if (!best || d > best.date) best = { number: n, date: d }
  }
  return best
}

/**
 * Faktury w jednej numeracji muszą iść po kolei datami: nie wystawimy faktury z datą wcześniejszą
 * niż ostatnia już wystawiona w tej samej serii i okresie (np. 30.11 po fakturze 5/12/2026 przy numeracji ciągłej).
 * Przy numeracji od 1 co miesiąc listopadowa faktura po grudniowej jest w porządku (inny okres).
 */
export function issueDateConflict(
  last: { number: string; date: string } | null,
  issueDate: string,
  today: string,
): string | null {
  if (!last || last.date <= issueDate.slice(0, 10)) return null
  const options =
    last.date === today
      ? `датою ${plDay(today)}`
      : `датою ${plDay(last.date)} (як останній) або сьогоднішньою (${plDay(today)})`
  return `Не можна виставити рахунок з датою ${plDay(issueDate)}: у цій нумерації вже є рахунок ${last.number} з датою ${plDay(last.date)}. Змініть дату виставлення і виставте його ${options}.`
}
