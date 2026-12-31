/**
 * Rozliczenie wypłat – teksty ekranu, Excela i pisma (jedyny plik krajowy modułu; SK/UA mają tu swoje wersje).
 */

import { APP_LOCALE } from '@/lib/country'
import { type LedgerOptions, type MatchHow, type UnassignedReason } from './core'

export type MarkStatus = 'demand_sent' | 'deduct_next' | 'settled'

/** Konto rozrachunków z pracownikami w wydruku z programu księgowego (PL: 231, przeciwstawne 404). */
export const LEDGER: LedgerOptions = { account: '661', payrollContra: /^(23|9[1-4])/ }

export const PR = {
  title: 'Звірка виплат',
  intro:
    'Скільки кожній людині належало за відомостями та актами і скільки вона отримала переказом або з каси. Програма сама пов’язує виплати з відомостями – також аванси раніше, виплати в іншому місяці і кілька відомостей одним переказом.',
  sourceMisk: 'З MiSK (відомості, акти, виписки, каса)',
  sourceImport: 'Виписка рахунку 661 з бухгалтерської програми',
  from: 'Від місяця',
  to: 'До місяця',
  refresh: 'Перерахувати',
  upload: 'Завантажити виписку рахунку 661 (Excel)',
  uploadHint:
    'Записи рахунку 661 з бухгалтерської програми як .xlsx або .csv: аналітичний рахунок особи (661-…), дата, документ, опис, сума Дт і Кт. Рядки з відомостей нарахування – це відомості, решта – виплати з банку та каси.',
  uploaded: (rows: number, people: number) => `Прочитано записів: ${rows}, осіб: ${people}.`,
  imports: 'Завантажені виписки',
  deleteImport: 'Видалити виписку',
  deleteImportConfirm: 'Видалити цю виписку і позначки осіб з неї?',
  noImports: 'Ще немає завантаженої виписки.',
  exportXlsx: 'Завантажити Excel',
  onlyDiff: 'Лише особи з різницею',
  search: 'Пошук особи',
  totalsPeople: 'Особи',
  totalsOver: 'Переплати (до повернення)',
  totalsUnder: 'Недоплати (до доплати)',
  totalsUnassigned: 'Виплати без відомості',
  person: 'Особа',
  due: 'Нараховано за відомостями',
  deductions: 'Утримання',
  net: 'До виплати',
  paid: 'Виплачено',
  diff: 'Різниця',
  status: 'Що зроблено',
  list: 'Відомість / акт',
  period: 'За місяць',
  date: 'Дата',
  amount: 'Сума',
  titleCol: 'Призначення платежу',
  source: 'Джерело',
  how: 'Зіставлення',
  overpaid: 'переплата',
  underpaid: 'недоплата',
  even: 'збігається',
  details: 'Деталі',
  unassignedHead: 'Виплати без відомості',
  demand: 'Вимога повернути',
  deduct: 'Утримати з наступної виплати',
  settle: 'З’ясовано',
  clearMark: 'Скасувати позначку',
  note: 'Примітка',
  save: 'Зберегти',
  cancel: 'Скасувати',
  print: 'Друкувати / зберегти PDF',
  popupBlocked: 'Браузер заблокував нове вікно – дозвольте спливаючі вікна.',
  noColumns:
    'Не знайдено колонок рахунку 661 і сум Дт/Кт. Завантажте виписку записів рахунку 661 з бухгалтерської програми (.xlsx або .csv).',
  empty: 'У цьому періоді немає відомостей і виплат.',
  noPeople: 'Немає осіб для показу.',
  deductHint:
    'Утримати переплату із заробітної плати можна лише у випадках ст. 127 КЗпП (напр. лічильна помилка – наказом протягом місяця) або за письмовою згодою працівника; інакше – через суд. Лист «Вимога повернути» має місце для такої згоди.',
  miskHint:
    'Нараховано: відомості з Кадрів (сума до виплати) і акти з табелів (коли за місяць немає відомості). Виплати: перекази з виписок на рахунок особи (з картки або за ім’ям отримувача) і видатки з каси з ім’ям у описі. Відшкодування покупок («ПОВЕРНЕННЯ ЗА …») пропускаються.',
  how_: { exact: 'та сама сума', title: 'місяць із призначення', fifo: 'найстаріша недоплачена' } as Record<
    MatchHow,
    string
  >,
  reason: (r: UnassignedReason, period?: string) =>
    r === 'no_list'
      ? `немає відомості за ${period ? `${period.slice(5, 7)}/${period.slice(0, 4)}` : 'цей місяць'}`
      : r === 'refund'
        ? 'надходження від особи (повернення)'
        : 'надлишок понад відомості',
  mark: {
    demand_sent: 'Вимогу надіслано',
    deduct_next: 'Утримати з наступної виплати',
    settled: 'З’ясовано',
  } as Record<MarkStatus, string>,
  billLabel: (period: string) => `Акт ${period.slice(5, 7)}/${period.slice(0, 4)}`,
  defaultImportName: 'Виписка рахунку 661',
  srcBank: 'виписка',
  srcCash: 'каса',
  letter: {
    button: 'Вимога повернути',
    heading: 'Вимога про повернення надміру виплаченої заробітної плати',
    place: 'Місто і дата',
    account: 'Рахунок компанії (IBAN) для повернення',
    deadlineDays: 'Строк повернення (днів)',
    consent: 'Додати згоду на утримання',
    body: (name: string, amount: string, days: number, account: string) =>
      `За результатами звірки відомостей і здійснених виплат встановлено, що Вам виплачено на ${amount} більше, ніж належало за відомостями та актами (перелік нижче). Просимо повернути ${amount} протягом ${days} днів з дня отримання листа${account ? ` на рахунок ${account}` : ''} з призначенням «Повернення переплати – ${name}». У разі питань або розбіжностей просимо звернутися до відділу кадрів.`,
    tableHead: ['Відомість / акт', 'За місяць', 'До виплати', 'Виплачено', 'Різниця'],
    unassigned: 'Виплати без відомості',
    total: 'Разом переплата',
    consentText: (amount: string) =>
      `Заява: даю згоду на утримання суми ${amount} з моєї найближчої заробітної плати (частинами / одноразово: ………………………………).`,
    signEmployer: 'Підпис роботодавця',
    signPerson: 'Дата і підпис особи',
  },
  xlsx: {
    sheetPeople: 'Особи',
    sheetLists: 'Відомості',
    sheetUnassigned: 'Виплати без відомості',
    total: 'РАЗОМ',
  },
}

export const fmtMoney = (v: number) =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
export const fmtDate = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '')
export const fmtPeriod = (p: string | null) => (p ? `${p.slice(5, 7)}/${p.slice(0, 4)}` : '–')
