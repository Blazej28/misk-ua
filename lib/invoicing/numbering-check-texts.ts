/**
 * Teksty kontroli ciągłości numeracji faktur (PL). Wersje SK/UA różnią się tylko tym plikiem.
 */
import { APP_LOCALE } from '@/lib/country'
import type { CheckSource } from './numbering-check'

export const NC_LOCALE = 'uk-UA'
export const NC_LINK = '/invoices/kontrola-numeracji'

const plural = (n: number, one: string, few: string, many: string) => {
  if (n === 1) return one
  const d = n % 10
  const h = n % 100
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many
}

export const NC_T = {
  title: 'Контроль безперервності нумерації рахунків',
  subtitle:
    'Після кожного імпорту (перенесення з іншої програми, завантажені файли) перевіряємо, чи в нумерації рахунків продажу немає пропущених номерів і дублікатів.',
  back: 'Назад до рахунків',
  checkNow: 'Перевірити зараз',
  checking: 'Перевіряю…',
  lastCheck: 'Остання перевірка',
  never: 'Ще не перевірялося',
  window: (from: string) => `Перевіряються рахунки, виставлені від ${from}`,
  allGood: 'Нумерація безперервна, дублікатів немає.',
  invoicesChecked: (n: number) => `перевірено ${n} ${plural(n, 'рахунок', 'рахунки', 'рахунків')}`,
  sources: {
    app: 'виставлені в застосунку',
    ksef: 'з електронних рахунків',
    import: 'з іншої програми',
    file: 'із завантажених файлів',
  } as Record<CheckSource, string>,
  sourceShort: { app: 'Застосунок', ksef: 'Е-рахунок', import: 'Імпорт', file: 'Файл' } as Record<CheckSource, string>,
  series: 'Виявлені серії нумерації',
  reset: { monthly: 'з 1 щомісяця', yearly: 'з 1 щороку', never: 'наскрізна' } as Record<string, string>,
  gapsTitle: 'Пропущені номери',
  gapsHelp:
    'Пропущений номер може означати рахунок, якого немає в застосунку (пропущений під час імпорту, виставлений в іншій програмі), або анульований номер. Додайте відсутній рахунок або позначте номер як з’ясований.',
  gapBetween: (after: string | null, before: string | null) =>
    after ? `між ${after} і ${before}` : `перед ${before} (початок періоду)`,
  gapCount: (n: number) => `${n} ${plural(n, 'номер', 'номери', 'номерів')}`,
  dupTitle: 'Дублікати номерів',
  dupHelp: 'Той самий номер є більш ніж на одному рахунку. Продаж може бути врахований двічі.',
  dupSame: 'Той самий рахунок збережено двічі (та сама дата і сума)',
  dupDifferent: 'Той самий номер на різних рахунках',
  possibleTitle: 'Можливі дублікати',
  possibleHelp:
    'Різні номери, але той самий покупець, та сама сума і той самий день виставлення. Перевірте, чи це не той самий продаж.',
  explain: 'З’ясовано',
  explainTitle: 'Позначити як з’ясоване',
  explainNote: 'Коротко: чому (напр. номер анульовано, рахунок в іншій програмі)',
  explainSave: 'Зберегти',
  cancel: 'Скасувати',
  dismissedCount: (n: number) =>
    `${n} ${plural(n, 'позиція з’ясована', 'позиції з’ясовані', 'позицій з’ясовано')} раніше`,
  showDismissed: 'Показати з’ясовані',
  restore: 'Повернути',
  open: 'Відкрити',
  noAccess: 'Немає доступу',
  cardTitle: 'Контроль нумерації',
  cardSummary: (gaps: number, dups: number, possible: number) => {
    const parts: string[] = []
    if (gaps) parts.push(`бракує ${gaps} ${plural(gaps, 'номера', 'номерів', 'номерів')}`)
    if (dups) parts.push(`${dups} ${plural(dups, 'дублікат', 'дублікати', 'дублікатів')}`)
    if (possible)
      parts.push(`${possible} ${plural(possible, 'можливий дублікат', 'можливі дублікати', 'можливих дублікатів')}`)
    return parts.join(', ')
  },
  cardOpen: 'Переглянути',
  amount: (n: number | null, cur: string | null) =>
    n == null
      ? ''
      : `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur ?? 'UAH'}`,
  triggers: {
    ksef: 'після отримання е-рахунків',
    import: 'після імпорту з іншої програми',
    file: 'після завантаження файлу',
    manual: 'вручну',
  } as Record<string, string>,
}

/** Powiadomienie (dzwonek i push) dla właściciela i księgowej. */
export const NC_NOTIFY = {
  title: (gaps: number, dups: number, possible: number, company: string) =>
    `Нумерація рахунків${company ? ` (${company})` : ''}: ${NC_T.cardSummary(gaps, dups, possible)}`,
  body: (trigger: string, sample: string[]) =>
    `Перевірка ${NC_T.triggers[trigger] ?? ''}${sample.length ? `: ${sample.join('; ')}` : ''}. Перегляньте: Рахунки → Продаж → Контроль нумерації.`.replace(
      /\s+\./,
      '.',
    ),
  gap: (from: string, to: string, count: number) =>
    count === 1 ? `бракує ${from}` : `бракує ${from} – ${to} (${count})`,
  dup: (number: string) => `дублікат ${number}`,
  possible: (a: string, b: string) => `можливий дублікат ${a} і ${b}`,
}
