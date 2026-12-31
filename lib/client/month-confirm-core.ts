/** Potwierdzenie kompletu dokumentów za miesiąc – czyste funkcje (bez bazy), wspólne dla panelu i WhatsAppa. */

import { APP_LOCALE } from '@/lib/country'
import { currentMonth, shiftMonth } from '@/lib/months'

/** Statusy pozycji listy dokumentów miesiąca, które nie blokują potwierdzenia kompletu. */
export const CHECKLIST_DONE_STATUSES: ReadonlySet<string> = new Set(['added', 'approved', 'not_applicable'])

// Polskie nazwy miesięcy we wszystkich odmianach (styczeń/stycznia/styczniu, luty/lutego…)
const MONTH_WORDS = [
  /^січ(ень|ня|ні|нем)$/,
  /^лют(ий|ого|ому|им)$/,
  /^берез(ень|ня|ні|нем)$/,
  /^квіт(ень|ня|ні|нем)$/,
  /^трав(ень|ня|ні|нем)$/,
  /^черв(ень|ня|ні|нем)$/,
  /^лип(ень|ня|ні|нем)$/,
  /^серп(ень|ня|ні|нем)$/,
  /^верес(ень|ня|ні|нем)$/,
  /^жовт(ень|ня|ні|нем)$/,
  /^листопад(а|і|ом)?$/,
  /^груд(ень|ня|ні|нем)$/,
]

/**
 * Miesiąc, o który chodzi w wiadomości („listopad gotowy”, „za poprzedni miesiąc”), w formacie YYYY-MM.
 * Bez wskazania – bieżący miesiąc (jak domyślnie w Panelu klienta). Nazwa miesiąca późniejszego niż
 * bieżący oznacza ubiegły rok (w styczniu „grudzień” to grudzień poprzedniego roku).
 */
export function monthFromText(text: string, now: Date = new Date()): string {
  const current = currentMonth(now)
  const t = (text || '').toLocaleLowerCase('uk-UA')
  if (/(минул|попередн)\S*\s+місяц/.test(t)) return shiftMonth(current, -1)
  for (const w of t.split(/[^\p{L}]+/u)) {
    const idx = MONTH_WORDS.findIndex(re => re.test(w))
    if (idx < 0) continue
    const [y, m] = current.split('-').map(Number)
    const year = idx + 1 > m ? y - 1 : y
    return `${year}-${String(idx + 1).padStart(2, '0')}`
  }
  return current
}
