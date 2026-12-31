/**
 * Panel inwestora – teksty wersji PL (SK/UA mają ten plik w swoim języku). Reszta plików lib/investor
 * i components/investor jest identyczna w 3 repo.
 */
import { APP_LOCALE } from '@/lib/country'
import type { FlowKind, GrantStatus, Signal, SignalCode } from './core'

export const INV_LOCALE = 'uk-UA'
export const INV_CURRENCY = 'UAH'

export const INV_T = {
  slogan: 'MiSK – ваш бізнес-портфель',
  title: 'Панель інвестора',
  subtitle: 'Найважливіші цифри ваших компаній в одному місці. Лише для перегляду.',
  menu: 'Панель інвестора',
  backToApp: 'Повернутися до програми',
  logout: 'Вийти',
  loading: 'Рахую ваш портфель…',
  error: 'Не вдалося завантажити дані. Оновіть сторінку.',
  needsMigration:
    'Панель чекає на оновлення бази (міграція «панель інвестора»). Цифри компаній уже працюють, учасники та гранти з’являться після оновлення.',
  empty:
    'У вашому портфелі ще немає компаній. Власник компанії може додати вас як учасника: Панель інвестора → «Учасники» → «Додати учасника» (ваш e-mail у MiSK).',
  portfolio: 'Увесь портфель',
  companies: 'Компанії',
  modeOwner: 'Власник',
  modeInvestor: 'Інвестор',
  asOf: 'Станом на',
  // Kafelki
  revenue12: 'Доходи за 12 міс.',
  costs12: 'Витрати за 12 міс.',
  result12: 'Результат за 12 міс.',
  margin: 'Маржа',
  cashNow: 'Гроші сьогодні',
  forecast90: 'Гроші через 90 днів',
  forecastRange: 'обережно – оптимістично',
  vsPrev: 'до попередніх 12 міс.',
  noCompare: 'немає порівняння',
  overdue: 'Прострочена дебіторка',
  net: 'без ПДВ',
  // Sekcje
  trendTitle: 'Скільки компанія заробляє',
  trendHint:
    'Доходи та витрати без ПДВ з рахунків (продажі за датою продажу, закупівлі за датою виставлення), останні 12 місяців.',
  revenue: 'Доходи',
  costs: 'Витрати',
  result: 'Результат',
  cashTitle: 'Прогноз: гроші',
  cashHint:
    'Залишок на рахунках + дебіторка в строк − закупівлі до оплати − податки та ЄСВ − постійні витрати (середнє за 3 міс.). Це оцінка.',
  days: 'днів',
  lowPoint: 'Найнижче',
  noCash: 'НЕСТАЧА ГРОШЕЙ',
  projectsTitle: 'Проєкти та бюджети',
  projectsHint:
    'Проєкти компанії: доходи й витрати, прив’язані до проєкту, бюджет (план) і ROI = (доходи − витрати) ÷ витрати.',
  projectsEmpty: 'Немає активних проєктів.',
  colProject: 'Проєкт',
  colBudget: 'Бюджет',
  colCosts: 'Витрати',
  colRevenue: 'Доходи',
  colRoi: 'ROI',
  budgetUsed: 'бюджету',
  myMoneyTitle: 'Де мої гроші',
  myMoneyHint: 'Ваші внески, позики та виплати, записані в панелі, і ваша частка в результаті компанії за 12 місяців.',
  myShare: 'Моя частка',
  contributed: 'Я вклав',
  loaned: 'Я позичив',
  paidOut: 'Виплачено (дивіденди, аванси)',
  repaid: 'Повернуті позики',
  inBusiness: 'Працює в компанії',
  cashReturn: 'Грошова віддача',
  shareOfResult: 'Моя частка результату за 12 міс.',
  noStake: 'Ви не записані як учасник цієї компанії.',
  peopleTitle: 'Хто за що відповідає',
  peopleHint: 'Учасники з часткою у % і зоною відповідальності та команда компанії з MiSK.',
  stakeholders: 'Учасники',
  team: 'Команда',
  noStakeholders: 'Ще немає записаних учасників.',
  reportsTitle: 'Останні розрахунки та декларації',
  reportsHint: 'Податки та внески, передані бухгалтерією (найновіші).',
  reportsEmpty: 'Немає розрахунків від бухгалтера.',
  paid: 'сплачено',
  toPay: 'до сплати',
  grantsTitle: 'Гранти та субсидії',
  grantsHint:
    'Можливості (шанси й подані заявки) та отримані гранти до звіту: скільки надали, скільки надійшло, скільки витрачено й до коли звітувати.',
  grantsEmpty: 'Грантів в обліку немає.',
  grantsPipeline: 'У підготовці',
  grantsGranted: 'Надано',
  grantsToSpend: 'Витратити й звітувати',
  nextDeadline: 'Найближчий строк',
  grantsWhere: 'Де шукати гранти',
  spent: 'витрачено',
  applyBy: 'заявка до',
  settleBy: 'звіт до',
  flowsTitle: 'Внески та виплати',
  flowsEmpty: 'Немає записаних внесків і виплат.',
  // Zarządzanie (tylko Właściciel)
  manage: 'Керувати',
  addStake: 'Додати учасника',
  editStake: 'Учасник',
  addFlow: 'Додати внесок або виплату',
  addGrant: 'Додати грант',
  editGrant: 'Грант',
  save: 'Зберегти',
  cancel: 'Скасувати',
  remove: 'Видалити',
  confirmRemove: 'Видалити? Це не можна скасувати.',
  saved: 'Збережено',
  removed: 'Видалено',
  fName: 'Ім’я та прізвище або компанія',
  fEmail: 'E-mail (обліковий запис у MiSK – тоді бачить Панель інвестора)',
  fShare: 'Частка, %',
  fRole: 'Посада (напр. Директор, Учасник, Інвестор)',
  fResponsibility: 'За що відповідає',
  fPanelAccess: 'Має доступ до Панелі інвестора (лише перегляд)',
  fStake: 'Учасник',
  fKind: 'Вид',
  fAmount: 'Сума',
  fDate: 'Дата',
  fProject: 'Проєкт (необов’язково)',
  fNote: 'Опис',
  fGrantName: 'Назва гранту',
  fProgram: 'Програма / установа',
  fStatus: 'Статус',
  fRequested: 'Запитувана сума',
  fGranted: 'Надана сума',
  fReceived: 'Надійшло',
  fSpent: 'Витрачено (у звіті)',
  fOwnShare: 'Власний внесок, %',
  fApplyDeadline: 'Строк заявки',
  fSettleDeadline: 'Строк звіту',
  fResponsible: 'Хто відповідає',
  fLink: 'Посилання на конкурс',
  none: '—',
  openInApp: 'Відкрити в програмі',
  chartView: 'Графік',
  tableView: 'Таблиця',
  stakeLinked: 'обліковий запис у MiSK',
  stakeNotLinked: 'без облікового запису – запросіть до MiSK на цей e-mail',
  mineBadge: 'Ви',
  sure: 'Точно?',
  stakeKind: 'Учасник',
  open: 'Відкрити',
  today: 'сьогодні',
  // Na co uważać, pokrycie kosztów, udziały, eksport
  signalsTitle: 'На що звернути увагу',
  signalsHint:
    'Попереджувальні сигнали з цифр компанії: гроші, результат, доходи, дебіторка, податки і строки грантів.',
  signalsNone: 'Без попереджувальних сигналів – цифри виглядають спокійно.',
  overdueShort: 'Прострочені',
  coverage: (m: number) =>
    `вистачає на ${new Intl.NumberFormat(INV_LOCALE, { maximumFractionDigits: 1 }).format(m)} міс. витрат`,
  sharesTotal: 'Разом частки',
  sharesFree: 'nieprzypisane',
  sharesOver: 'понад 100% – виправте частки',
  exportCsv: 'Pobierz CSV',
  csvMonths: 'Місяць',
  csvSection: 'Sekcja',
  csvFlows: 'Внески та виплати',
  csvResults: 'Результати за місяцями',
  csvProjects: 'Проєкти',
  editFlow: 'Внесок або виплата',
  edit: 'Popraw',
  logoutLabel: 'Wyloguj z MiSK',
} as const

/** Treść sygnałów „Na co uważać” (kwoty w PLN). */
export const SIGNAL_TEXT: Record<
  SignalCode,
  (s: Signal, fmt: { money: (n: number) => string; date: (d: string | null | undefined) => string }) => string
> = {
  cash_negative: (s, f) => `Прогноз: брак грошей (найменше ${f.money(s.value ?? 0)} приблизно ${f.date(s.date)}).`,
  tax_overdue: (s, f) => `Податки або внески прострочені: ${f.money(s.value ?? 0)} до сплати.`,
  loss: (s, f) => `Збиток за 12 місяців: ${f.money(s.value ?? 0)}.`,
  revenue_drop: s => `Доходи впали на ${Math.abs(Math.round(s.value ?? 0))}% порівняно з попередніми 12 місяцями.`,
  overdue_high: (s, f) => `Багато простроченої дебіторки: ${f.money(s.value ?? 0)} (понад чверть доходів кварталу).`,
  low_coverage: s =>
    `Грошей вистачає менше ніж на місяць витрат (${new Intl.NumberFormat(INV_LOCALE, { maximumFractionDigits: 1 }).format(s.value ?? 0)} міс.).`,
  grant_deadline: (s, f) => `Строк гранту: ${f.date(s.date)} (протягом 30 днів).`,
}

export const FLOW_LABELS: Record<FlowKind, string> = {
  contribution: 'Внесок (статутний капітал, додатковий)',
  loan: 'Позика компанії',
  payout: 'Виплата (дивіденди, аванс)',
  loan_repayment: 'Повернення позики',
}

export const GRANT_STATUS_LABELS: Record<GrantStatus, string> = {
  opportunity: 'Шанс',
  applied: 'Заявку подано',
  granted: 'Надано',
  settling: 'Звітування',
  settled: 'Закрито',
  rejected: 'Відхилено',
}

export const ROLE_LABELS: Record<string, string> = {
  company_owner: 'Власник',
  company_admin: 'Адміністратор',
  accountant: 'Бухгалтер',
  hr: 'Кадри',
  invoicer: 'Виставляє рахунки',
  viewer: 'Перегляд',
  employee: 'Працівник',
}

/** Oficjalne miejsca, gdzie szukać grantów i dotacji w Polsce. */
export const GRANT_SOURCES: { name: string; hint: string; url: string }[] = [
  { name: 'Дія.Бізнес', hint: 'Гранти й програми підтримки для підприємців', url: 'https://business.diia.gov.ua' },
  { name: 'Український фонд стартапів', hint: 'Гранти для інноваційних стартапів', url: 'https://usf.com.ua' },
  {
    name: 'Державна служба зайнятості',
    hint: 'Компенсації та гранти на створення робочих місць',
    url: 'https://www.dcz.gov.ua',
  },
  { name: 'EU4Business', hint: 'Програми ЄС для малого й середнього бізнесу', url: 'https://eu4business.eu' },
]

/** Komunikaty błędów API panelu. */
export const INV_E = {
  noAccess: 'Немає доступу до цієї компанії',
  preview: 'Перегляд «як» – без збереження',
  managersOnly: 'Лише Власник компанії',
  unknownType: 'Невідомий вид',
  notFound: 'Не знайдено',
  name: 'Вкажіть ім’я та прізвище або назву',
  email: 'Неправильний e-mail',
  share: 'Частка: від 0 до 100%',
  shareTotal: 'Сума часток усіх учасників перевищила б 100%',
  stake: 'Виберіть учасника',
  kind: 'Виберіть вид',
  amount: 'Вкажіть суму більше нуля',
  grantName: 'Вкажіть назву гранту',
} as const

/** Назви податків у «Останні розрахунки та декларації». */
export const TAX_LABELS: Record<string, string> = {
  VAT: 'ПДВ',
  PIT: 'ПДФО',
  PIT4: 'ПДФО (зарплата)',
  CIT: 'Податок на прибуток',
  ZUS: 'ЄСВ',
  ZUS_SPOLKA: 'ЄСВ',
  PPK: 'Пенсійні внески',
  OTHER: 'Інше',
}
