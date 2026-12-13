/** Підтвердження комплекту документів за місяць – чисті функції (без бази), спільні для панелі та WhatsApp. */

import { currentMonth, shiftMonth } from '@/lib/months'

/** Статуси позицій списку документів місяця, які не блокують підтвердження комплекту. */
export const CHECKLIST_DONE_STATUSES: ReadonlySet<string> = new Set(['added', 'approved', 'not_applicable'])

// Українські назви місяців у всіх відмінках (січень/січня/січні…)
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
 * Місяць, про який ідеться в повідомленні («листопад готовий», «за минулий місяць»), у форматі YYYY-MM.
 * Без зазначення – поточний місяць (як за замовчуванням у Панелі клієнта). Назва місяця, пізнішого за
 * поточний, означає минулий рік (у січні «грудень» – це грудень попереднього року).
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
