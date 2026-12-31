import { APP_LOCALE } from '@/lib/country'
import type { InspectionItemDef, InspectionTemplate, PeriodWords } from './core'

/**
 * Kontrola z urzędu – teksty, szablony kontroli i słowa wersji UA.
 * Kod (lib/inspections/core.ts, collect.ts, store.ts, export.ts, trasy /api/kontrole, ekrany /client/kontrole)
 * jest wspólny dla PL, SK i UA; kraj zmienia tylko ten plik.
 */

export const LOCALE = 'uk-UA'

/** Wszystkie dokumenty, o które mogą prosić urzędy (szablony wybierają z tej listy). */
export const ITEMS: Record<string, InspectionItemDef> = {
  ledger: {
    key: 'ledger',
    label: 'Облік (книга обліку доходів ФОП або бухгалтерські регістри)',
    hint: 'За весь період перевірки – вивантаження з облікової програми.',
    sources: ['ledger'],
  },
  sales: {
    key: 'sales',
    label: 'Видані рахунки, видаткові накладні та акти',
    hint: 'Усі документи продажу за період.',
    sources: ['sales'],
  },
  purchases: {
    key: 'purchases',
    label: 'Отримані рахунки, накладні, акти та чеки',
    hint: 'Фото документів, документи з пошти та імпорту.',
    sources: ['purchases'],
  },
  bank: {
    key: 'bank',
    label: 'Банківські виписки',
    hint: 'Виписки з усіх рахунків компанії за період перевірки.',
    sources: ['bank'],
  },
  cash: { key: 'cash', label: 'Касова книга, ПКО і ВКО', sources: ['cash'] },
  fiscal: { key: 'fiscal', label: 'Z-звіти РРО / ПРРО', sources: ['fiscal'] },
  vat: { key: 'vat', label: 'Декларації з ПДВ і реєстр податкових накладних', sources: ['vat'] },
  taxes: {
    key: 'taxes',
    label: 'Податкові декларації та підтвердження сплати податків',
    hint: 'ПДВ, єдиний податок, податок на прибуток, ПДФО – суми та платіжки.',
    sources: ['taxes'],
  },
  contracts: {
    key: 'contracts',
    label: 'Договори з контрагентами (оренда, лізинг, постачальники, покупці)',
    sources: ['contracts'],
  },
  assets: { key: 'assets', label: 'Облік основних засобів', sources: ['assets'] },
  transport: {
    key: 'transport',
    label: 'ТТН, CMR і митні декларації (експорт, імпорт)',
    hint: 'Документи, що товар вивезено / доставлено покупцю.',
  },
  payroll: { key: 'payroll', label: 'Відомості нарахування та виплати зарплати', sources: ['payroll'] },
  zus: {
    key: 'zus',
    label: 'Звітність з ЄСВ і ПДФО (податковий розрахунок) та підтвердження сплати',
    sources: ['zus'],
  },
  employment: {
    key: 'employment',
    label: 'Трудові договори, ЦПД і накази про прийняття',
    sources: ['employment'],
  },
  attendance: { key: 'attendance', label: 'Табель обліку робочого часу', sources: ['attendance'] },
  hr_docs: {
    key: 'hr_docs',
    label: 'Інструктажі з охорони праці та медогляди працівників',
    sources: ['hr_docs'],
  },
  personal_files: {
    key: 'personal_files',
    label: 'Особові справи працівників',
    hint: 'Договори, накази, заяви, копії документів працівників.',
  },
  sick: { key: 'sick', label: 'Електронні лікарняні та заяви-розрахунки' },
  registrations: { key: 'registrations', label: 'Повідомлення до ДПС про прийняття працівників на роботу' },
  regulations: { key: 'regulations', label: 'Правила внутрішнього трудового розпорядку та положення про оплату праці' },
  foreigners: {
    key: 'foreigners',
    label: 'Дозволи на застосування праці та посвідки іноземців',
    sources: ['foreigners'],
  },
  grants: { key: 'grants', label: 'Договір і звіти щодо компенсації від центру зайнятості' },
  st_authorization: {
    key: 'st_authorization',
    label: 'Довіреність на представлення компанії під час перевірки',
    statement: true,
  },
  st_place: { key: 'st_place', label: 'Заява про місце зберігання документів', statement: true },
  st_accounts: { key: 'st_accounts', label: 'Заява про банківські рахунки компанії', statement: true },
  st_cash_register: { key: 'st_cash_register', label: 'Заява про РРО / ПРРО', statement: true },
  st_people: {
    key: 'st_people',
    label: 'Заява про працівників і осіб за ЦПД',
    statement: true,
  },
  st_complete: {
    key: 'st_complete',
    label: 'Заява про повноту наданих документів',
    statement: true,
  },
}

export const TEMPLATES: InspectionTemplate[] = [
  {
    key: 'dps_doc',
    label: 'Документальна перевірка ДПС (прибуток / єдиний податок)',
    authority: 'Державна податкова служба',
    description: 'Податкова перевіряє облік, доходи і витрати, сплату податку на прибуток або єдиного податку.',
    keywords: [
      'документальн',
      'податок на прибуток',
      'податку на прибуток',
      'єдиного податку',
      'єдиний податок',
      'податкова',
      'податкової',
      'дпс',
    ],
    items: [
      'ledger',
      'sales',
      'purchases',
      'bank',
      'cash',
      'taxes',
      'contracts',
      'assets',
      'st_authorization',
      'st_place',
      'st_accounts',
      'st_complete',
    ],
  },
  {
    key: 'dps_pdv',
    label: 'Перевірка ПДВ / бюджетне відшкодування',
    authority: 'Державна податкова служба',
    description:
      'Перевірка декларацій з ПДВ, податкових накладних, первинних документів і платежів – напр. перед бюджетним відшкодуванням.',
    keywords: [
      'пдв',
      'бюджетн відшкодуван',
      'бюджетне відшкодування',
      'бюджетного відшкодування',
      'податкових накладних',
      'податкові накладні',
      'податкової накладної',
    ],
    items: ['vat', 'sales', 'purchases', 'bank', 'contracts', 'transport', 'st_authorization', 'st_accounts'],
  },
  {
    key: 'dps_rro',
    label: 'Фактична перевірка ДПС (РРО / ПРРО, готівка, працівники)',
    authority: 'Державна податкова служба',
    description: 'Перевірка розрахункових операцій, касових документів, ліцензій і оформлення працівників на місці.',
    keywords: ['фактичн', 'рро', 'прро', 'розрахункових операцій', 'касов', 'готівк'],
    items: ['fiscal', 'cash', 'sales', 'employment', 'payroll', 'st_authorization', 'st_cash_register', 'st_people'],
  },
  {
    key: 'esv',
    label: 'Перевірка ЄСВ і ПДФО (роботодавець)',
    authority: 'Державна податкова служба',
    description:
      'Перевірка нарахування та сплати ЄСВ, ПДФО і військового збору з зарплат, звітності податкового агента.',
    keywords: [
      'єсв',
      'єдиного внеску',
      'єдиний внесок',
      'пдфо',
      'податкового агента',
      'податковий агент',
      'військового збору',
    ],
    items: [
      'zus',
      'payroll',
      'employment',
      'attendance',
      'sick',
      'registrations',
      'bank',
      'st_authorization',
      'st_people',
      'st_complete',
    ],
  },
  {
    key: 'pfu',
    label: 'Перевірка ПФУ (лікарняні, декретні)',
    authority: 'Пенсійний фонд України',
    description:
      'ПФУ перевіряє правильність призначення та виплати допомоги з тимчасової непрацездатності і вагітності та пологів.',
    keywords: [
      'пенсійн',
      'пфу',
      'фонд соціального страхування',
      'фсс',
      'лікарнян',
      'матеріального забезпечення',
      'страхових виплат',
    ],
    items: ['sick', 'payroll', 'employment', 'attendance', 'zus', 'bank', 'st_authorization', 'st_people'],
  },
  {
    key: 'dpp',
    label: 'Інспекційне відвідування Держпраці',
    authority: 'Державна служба з питань праці',
    description:
      'Інспектор праці перевіряє трудові договори, робочий час, зарплату, охорону праці і неоформлених працівників.',
    keywords: [
      'держпрац',
      'інспекційн',
      'інспектор праці',
      'інспектора праці',
      'трудового законодавства',
      'неоформлен',
    ],
    items: [
      'employment',
      'personal_files',
      'attendance',
      'payroll',
      'hr_docs',
      'regulations',
      'foreigners',
      'st_authorization',
      'st_people',
    ],
  },
  {
    key: 'czn',
    label: 'Перевірка центру зайнятості (компенсації, іноземці)',
    authority: 'Державний центр зайнятості',
    description: 'Звіт щодо компенсацій роботодавцю або працевлаштування іноземців.',
    keywords: ['центр зайнятості', 'центру зайнятості', 'компенсац', 'іноземц', 'застосування праці'],
    items: ['grants', 'employment', 'payroll', 'zus', 'foreigners', 'bank', 'st_authorization', 'st_people'],
  },
  {
    key: 'insha',
    label: 'Інша перевірка',
    authority: 'Інший орган',
    description: 'Власний список – додайте документи, яких вимагає орган.',
    keywords: [],
    items: ['sales', 'purchases', 'bank', 'contracts', 'st_authorization'],
  },
  {
    // Bez kontroli: kopia wszystkich dokumentów firmy z programu za okres (prawo do przenoszenia danych, zmiana programu)
    key: 'eksport_danych',
    label: 'Експорт даних компанії (копія, без перевірки)',
    authority: 'Компанія – власна копія',
    description:
      'Усі документи компанії з програми за вибраний період в одному пакеті ZIP: рахунки, виписки, каса, реєстр ПДВ, договори, кадри і зарплата, з описом у CSV.',
    keywords: ['експорт даних компанії', 'експорт даних фірми', 'копія даних компанії', 'eksport danych firmy'],
    items: [
      'ledger',
      'sales',
      'purchases',
      'bank',
      'cash',
      'fiscal',
      'vat',
      'taxes',
      'contracts',
      'assets',
      'payroll',
      'zus',
      'employment',
      'attendance',
      'hr_docs',
      'foreigners',
    ],
  },
]

export const FALLBACK_KIND = 'dps_doc'

/** Rodzaje zobowiązań (tax_obligations.tax_type) będące składkami – pozycja ZUS, reszta to podatki. */
export const SOCIAL_TAX_TYPES = ['ZUS', 'ZUS_SPOLKA']

/** Treść wzoru oświadczenia (PDF do podpisu). */
export function statementText(
  key: string,
  c: {
    company: string
    taxId: string | null
    address: string | null
    period: string
    authority: string
    today: string
    label: string
  },
): string {
  const who = `${c.company}${c.taxId ? `, код ЄДРПОУ / РНОКПП ${c.taxId}` : ''}${c.address ? `, ${c.address}` : ''}`
  const head = `${c.today}\n\n${who}\n\n${c.authority}\n\nЩодо: перевірка за період ${c.period}\n\n`
  const sign = `\n\n\n…………………………………………\n(дата і підпис особи, уповноваженої діяти від імені компанії)`
  const body: Record<string, string> = {
    st_authorization: `ДОВІРЕНІСТЬ\n\nЦією довіреністю уповноважую ………………………………………… (паспорт / РНОКПП: ……………………) представляти компанію під час перевірки, надавати пояснення, подавати та передавати документи і отримувати документи, пов’язані з перевіркою.`,
    st_place: `ЗАЯВА ПРО МІСЦЕ ЗБЕРІГАННЯ ДОКУМЕНТІВ\n\nЗаявляю, що первинні та облікові документи компанії за період перевірки зберігаються за адресою: …………………………………………, в електронному вигляді – у програмі MiSK. Відповідальна особа: …………………………………………`,
    st_accounts: `ЗАЯВА ПРО БАНКІВСЬКІ РАХУНКИ\n\nЗаявляю, що в період перевірки компанія мала такі банківські рахунки:\n1. ……………………………………………………………\n2. ……………………………………………………………\nІнших рахунків компанія не мала.`,
    st_cash_register: `ЗАЯВА ПРО РРО / ПРРО\n\nЗаявляю, що в період перевірки компанія: ☐ не застосовувала РРО / ПРРО / ☐ застосовувала РРО / ПРРО з фіскальними номерами: ……………………………………, місце використання: ……………………………………`,
    st_people: `ЗАЯВА ПРО ПРАЦІВНИКІВ І ОСІБ ЗА ЦПД\n\nЗаявляю, що в період перевірки в компанії працювало за трудовими договорами …… осіб, за цивільно-правовими договорами …… осіб, інші особи: ……………………………………`,
    st_complete: `ЗАЯВА ПРО ПОВНОТУ ДОКУМЕНТІВ\n\nЗаявляю, що надані документи за період перевірки є повними та відповідають оригіналам.`,
  }
  return `${head}${body[key] ?? `${c.label.toUpperCase()}\n\n……………………………………………………………\n……………………………………………………………`}${sign}`
}

export const PERIOD_WORDS: PeriodWords = {
  months: [
    ['січн', 'січен'],
    ['лют'],
    ['березн', 'березен'],
    ['квітн', 'квітен'],
    ['травн', 'травен'],
    ['червн', 'червен'],
    ['липн', 'липен'],
    ['серпн', 'серпен'],
    ['вересн', 'вересен'],
    ['жовтн', 'жовтен'],
    ['листопад'],
    ['грудн', 'груден'],
  ],
  year: ['рік', 'року', 'р.'],
  quarter: ['квартал', 'кварталу', 'кварталі', 'кв'],
}

/** „mam kontrolę …”, „przygotuj dokumenty do kontroli …” */
export const COMMAND_WORDS = {
  topic: ['перевірк', 'інспекційн', 'інспекці'],
  intent: [
    'маю ',
    'у мене',
    'в мене',
    'буде',
    'підготу',
    'збер',
    'повідомлен',
    'прийде',
    'приходить',
    'почина',
    'які документи',
  ],
}

export const IT = {
  tab: 'Перевірка від держоргану',
  title: 'Перевірка від держоргану',
  intro:
    'Коли орган повідомляє про перевірку, створіть її тут або завантажте лист – MiSKA збере документи з програми в одне місце (як посилання, без копіювання), покаже, чого бракує, і попросить решту.',
  newInspection: 'Нова перевірка',
  fromNotice: 'Завантажити лист або e-mail про перевірку',
  /** Przycisk „Eksport danych firmy” (rodzaj eksport_danych) */
  exportData: 'Експорт даних компанії',
  exportCreate: 'Зібрати документи',
  none: 'Поки що немає жодної перевірки.',
  kind: 'Вид перевірки',
  authority: 'Орган',
  titleField: 'Назва (необов’язково)',
  titlePlaceholder: 'напр. Перевірка ПДВ – бюджетне відшкодування за листопад',
  periodFrom: 'Період з',
  periodTo: 'Період до',
  deadline: 'Строк подання документів (необов’язково)',
  create: 'Створити перевірку',
  cancel: 'Скасувати',
  creating: 'Створюю…',
  analyzing: 'MiSKA читає лист…',
  noticeTitle: 'Лист або e-mail про перевірку',
  noticeHint:
    'Завантажте PDF або фото листа, виберіть документ із Моїх документів або вставте текст e-mail – MiSKA розпізнає вид, період і список документів.',
  chooseFile: 'Вибрати файл',
  pasteText: 'або вставте текст e-mail',
  analyze: 'Проаналізувати',
  analyzed: 'MiSKA розпізнала лист – перевірте дані і створіть перевірку.',
  fromRequested: 'Орган вимагає також',
  periodMissing: 'Вкажіть період перевірки з–до.',
  periodBad: 'Дата «до» раніше за дату «з».',
  kindMissing: 'Виберіть вид перевірки.',
  statusLabel: { preparing: 'Готується', ready: 'Готово до передачі', closed: 'Завершена' } as Record<string, string>,
  itemStatus: { ok: 'є', missing: 'бракує', requested: 'запитано', na: 'не стосується' } as Record<string, string>,
  counts: (ok: number, missing: number) => `${ok} є · ${missing} бракує`,
  requiredDocs: 'Потрібні документи',
  found: (n: number) => `${n} док.`,
  showMore: (n: number) => `і ще ${n} – відкрити весь список`,
  openList: 'Відкрити список',
  open: 'Відкрити',
  addFile: 'Додати файл',
  pickDoc: 'З Моїх документів',
  pickDocTitle: 'Виберіть документи з Моїх документів',
  pickSearch: 'Пошук за назвою або контрагентом',
  pickSave: 'Прикріпити',
  notApplicable: 'Не стосується',
  applicable: 'Стосується',
  removeDoc: 'Відкріпити',
  statementPdf: 'Зразок заяви (PDF)',
  requestMissing: 'Попросити відсутні',
  requestTitle: 'Запит на відсутні документи',
  requestHint:
    'Особи з компанії з доступом до документів отримають сповіщення у дзвіночку та e-mail зі списком. Документи додадуть тут або в Моїх документах.',
  requestNote: 'Примітка (необов’язково)',
  requestSend: 'Надіслати запит',
  requestSent: (n: number) => `Запит надіслано (${n} ${n === 1 ? 'пункт' : n < 5 ? 'пункти' : 'пунктів'}).`,
  nothingMissing: 'Нічого не бракує – усі пункти доповнені або «не стосується».',
  exportZip: 'Завантажити пакет (ZIP)',
  exporting: 'Готую пакет…',
  exportHint: 'У пакеті: файли документів, згруповані як у списку, XML і опис документів (PDF і CSV).',
  status: 'Статус',
  setStatus: 'Змінити статус',
  delete: 'Видалити перевірку',
  deleteConfirm: 'Видалити перевірку? Документи залишаться в програмі, зникне лише цей список.',
  deleted: 'Перевірку видалено.',
  notice: 'Лист про перевірку',
  summary: 'Що пише орган',
  deadlineLabel: (d: string) => `Строк: ${d}`,
  back: 'Усі перевірки',
  source: { form: 'додано вручну', notice: 'з листа', miska: 'через MiSKA' } as Record<string, string>,
  loading: 'Завантаження…',
  errLoad: 'Не вдалося завантажити перевірку.',
  saved: 'Збережено.',
  onlyOwner: 'Перевірку створює і змінює особа з правом додавати документи.',
  hintMiska: 'Можна також написати MiSKA: «у мене перевірка ЄСВ, підготуй документи з 01.2025 до 06.2025».',
}

/** Teksty serwera (API, powiadomienia, MiSKa, paczka). */
export const IS = {
  noAccess: 'Немає доступу до цієї компанії',
  notFound: 'Такої перевірки немає',
  badKind: 'Невідомий вид перевірки',
  badPeriod: 'Вкажіть правильний період з–до (не більше 10 років).',
  missingTable: 'Перевірки чекають на запуск міграції scripts/272-kontrola-z-urzedu.sql.',
  noticeEmpty: 'Завантажте файл, виберіть документ або вставте текст листа.',
  noticeFailed: 'Не вдалося прочитати лист. Виберіть вид і період вручну.',
  noticeTooBig: 'Файл завеликий для читання (не більше 15 МБ).',
  requestNotifTitle: (title: string) => `Перевірка: бракує документів – ${title}`,
  requestNotifBody: (items: string[], period: string, deadline: string | null, note: string | null) =>
    `Для перевірки за період ${period} ще потрібні: ${items.join('; ')}.${deadline ? ` Строк: ${deadline}.` : ''}${note ? ` ${note}` : ''} Додайте їх у Мої документи → «Перевірка від держоргану» (кнопка «Додати файл» біля пункту).`,
  requestEmailButton: 'Відкрити перевірку',
  zipIndexTitle: (title: string) => `Опис документів – ${title}`,
  zipIndexMeta: (company: string, period: string, authority: string) => [
    `Компанія: ${company}`,
    `Період перевірки: ${period}`,
    `Орган: ${authority}`,
    `Підготовлено в MiSK – Моя Інтерактивна Супер Бухгалтерка`,
  ],
  zipIndexName: '00 Опис документів',
  zipNoFile: 'у програмі (без файлу)',
  zipSkipped: (n: number) => `Пропущено файлів понад ліміт пакета: ${n} – завантажте їх із програми.`,
  zipCsvHeader: ['Пункт', 'Статус', 'Документ', 'Дата', 'Сума', 'Файл у пакеті', 'Посилання в програмі'],
  zipFolderStatements: 'Заяви',
  pdfCreator: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
  statementFile: (label: string) => `Зразок – ${label}.pdf`,
  miskaNoPeriod: (kind: string) =>
    `Підготую документи до перевірки (${kind}). За який період? Напишіть, напр., «з 01.01.2025 до 31.12.2025» або «за 2025 рік».`,
  miskaNoRight: 'У вас немає права додавати документи в цій компанії, тому перевірку не створю. Попросіть власника.',
  miskaCreated: (kind: string, period: string, ok: number, missing: number, missingLabels: string[]) =>
    `📁 Створила перевірку «${kind}» за період ${period} у Мої документи → «Перевірка від держоргану». Зібрала те, що є в програмі: пунктів є – ${ok}, бракує – ${missing}${missingLabels.length ? ` (${missingLabels.slice(0, 6).join('; ')}${missingLabels.length > 6 ? '…' : ''})` : ''}. У перевірці можна додати відсутні файли, завантажити зразки заяв, попросити відсутні документи і завантажити пакет ZIP.`,
  miskaExisting: (kind: string, period: string) => `Перевірка «${kind}» за період ${period} вже є – відкриваю її.`,
  miskaWhichKind: (kinds: string[]) =>
    `Підготую документи до перевірки. Яка це перевірка? ${kinds.join('; ')}. Напишіть, напр., «у мене перевірка ПДВ за 2025 рік» або завантажте лист у Мої документи → «Перевірка від держоргану».`,
  miskaHelp:
    '• **Підготувати документи до перевірки** – напр. «у мене перевірка ЄСВ, підготуй документи з 01.2025 до 06.2025» або «буде перевірка ПДВ за 2025 рік»: створю перевірку в Мої документи → «Перевірка від держоргану», зберу документи з програми і покажу, чого бракує.',
  aiCountry: 'Україна',
}

/** Opisy rekordów zebranych z programu (lib/inspections/collect.ts). */
export const SRC = {
  document: 'Документ',
  contract: 'Договір',
  asset: 'Основний засіб',
  salesNoNumber: 'Виданий рахунок',
  purchaseNoNumber: 'Отриманий рахунок',
  bankImport: (file: string | null, account: string | null, n: number | null) =>
    `Виписка (імпорт операцій)${file ? ` ${file}` : ''}${account ? `, рахунок …${account.replace(/\s/g, '').slice(-4)}` : ''}${n ? `, операцій: ${n}` : ''}`,
  cashKind: (k: string | null) => (k === 'in' ? 'ПКО' : k === 'out' ? 'ВКО' : 'Каса'),
  fiscal: (type: string | null, no: string | null) =>
    `${type === 'monthly' ? 'Місячний' : 'Денний'} Z-звіт${no ? ` № ${no}` : ''}`,
  kpir: (n: number) => `Книга обліку доходів: записів за період – ${n}`,
  gl: (n: number) => `Бухгалтерські регістри (журнал): записів за період – ${n}`,
  jpk: (variant: string | null, month: number, year: number, correction: boolean) =>
    `${variant || 'ПДВ'} за ${String(month).padStart(2, '0')}.${year}${correction ? ' (уточнююча)' : ''}`,
  obligation: (type: string | null, month: string | null, status: string | null) =>
    `${type ?? 'Податок'} за ${month ? `${month.slice(5, 7)}.${month.slice(0, 4)}` : '?'}${status === 'paid' ? ' – сплачено' : ''}`,
  zusDecl: (type: string | null, month: number, year: number) =>
    `Звіт ${type || 'ЄСВ'} за ${String(month).padStart(2, '0')}.${year}`,
  payroll: (start: string | null) =>
    `Відомість зарплати${start ? ` за ${start.slice(5, 7)}.${start.slice(0, 4)}` : ''}`,
  attendance: (period: string | null) => `Табель${period ? ` за ${period.slice(5, 7)}.${period.slice(0, 4)}` : ''}`,
}
