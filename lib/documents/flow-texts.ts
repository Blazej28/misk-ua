/**
 * Teksty przepływu dokumentów klient → księgowa (statusy, źródła, powiadomienia) w języku tej wersji aplikacji.
 * W wersjach SK / UA ten plik ma te same klucze w języku kraju – reszta kodu (lib/documents/flow*.ts,
 * „Wszystkie dokumenty”, „Moje dokumenty”) jest wspólna.
 */
import { APP_LOCALE } from '@/lib/country'
import type { FlowStatus, FlowSource } from './flow'

export const FLOW_LOCALE = 'uk-UA'
export const FLOW_CURRENCY = 'UAH'

export const FLOW_STATUS_LABELS: Record<FlowStatus, string> = {
  received: 'Отримано',
  to_verify: 'На перевірку',
  to_clarify: 'Потребує пояснення',
  approved: 'Затверджено',
  booked: 'Проведено',
  rejected: 'Відхилено',
}

export const FLOW_STATUS_HINTS: Record<FlowStatus, string> = {
  received: 'Документ надійшов до фірми, бухгалтер ще його не переглянув',
  to_verify: 'Бухгалтер перевіряє документ (або клієнт відповів на запитання)',
  to_clarify: 'Бухгалтеру потрібне пояснення від клієнта',
  approved: 'Бухгалтер прийняв документ в облік',
  booked: 'Документ проведено в обліку',
  rejected: 'Документ не буде враховано',
}

export const FLOW_SOURCE_LABELS: Record<FlowSource, string> = {
  upload: 'Веб-панель',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  ksef: 'Закупівлі',
  other: 'Інше',
}

/** Nazwa systemu e-faktur, z którego pobierane są faktury zakupu (PL: KSeF). Pusty = brak takiego źródła. */
export const E_INVOICE_SYSTEM = 'Закупівлі'

/** Fakturę z KSeF księguje się na jej karcie (KPiR) – „Zaksięgowany” ustawia się sam. W SK / UA: ręcznie (true). */
export const MANUAL_E_INVOICE_BOOKING = false

/** Karta faktury zakupu (tabela ksef_imported_invoices). */
export const purchaseInvoiceHref = (_id: string) => `/invoices?tab=purchases`

export const FLOW_TEXTS = {
  pageTitle: 'Усі документи',
  pageIntro:
    'Документи клієнтів із веб-панелі, WhatsApp, e-mail і рахунки постачальників в одному місці. Змінюйте статус: отримано → на перевірку → затверджено → проведено, а коли чогось бракує – «Потребує пояснення» із запитанням до клієнта.',
  scopeCompany: 'Ця фірма',
  scopeMine: 'Усі мої фірми',
  filterOpen: 'До виконання',
  filterAll: 'Усі',
  allSources: 'Усі джерела',
  search: 'Пошук за назвою, контрагентом, фірмою…',
  colDate: 'Додано',
  colCompany: 'Фірма',
  colDocument: 'Документ',
  colSource: 'Джерело',
  colAmount: 'Сума',
  colStatus: 'Статус',
  empty: 'У цьому поданні немає документів.',
  chooseCompany: 'Виберіть фірму вгорі або перемкніть на «Усі мої фірми».',
  open: 'Відкрити',
  openFile: 'Показати файл',
  openInvoice: 'Закупівлі',
  reanalyze: 'Проаналізувати ще раз (AI)',
  reanalyzeBusy: 'AI читає документ ще раз…',
  reanalyzeDone: 'Документ проаналізовано ще раз',
  reanalyzeStillFailed:
    'AI і цього разу не прочитав файл. Відкрийте документ і виберіть вид вручну: ⋯ → «Змінити тип».',
  reanalyzeError: 'Не вдалося проаналізувати документ',
  setStatus: 'Змінити статус',
  selected: (n: number) => `Вибрано: ${n}`,
  clarifyTitle: 'Потребує пояснення',
  clarifyPrompt: 'Напишіть, чого бракує або що ви питаєте в клієнта. Клієнт отримає сповіщення.',
  clarifyPlaceholder: 'напр. Прошу рахунок замість чека / чого стосується ця витрата?',
  send: 'Надіслати',
  cancel: 'Скасувати',
  saved: 'Статус збережено',
  saveError: 'Не вдалося змінити статус',
  loadError: 'Не вдалося завантажити документи',
  noteFromAccountant: 'Запитання бухгалтера',
  answerFromClient: 'Відповідь клієнта',
  answerTitle: 'Відповісти бухгалтеру',
  answerPlaceholder: "Пояснення для бухгалтера (напр. це закупівля матеріалів для об'єкта X)",
  answerSend: 'Надіслати пояснення',
  answerSent: 'Пояснення надіслано – документ повернувся бухгалтеру на перевірку',
  bookedOnlyInBooks: 'Статус «Проведено» ставить бухгалтер.',
  onlyAccountant: 'Статус може змінити бухгалтер фірми.',
  truncated: 'Показано найновіші документи. Звузьте фільтр, щоб побачити старіші.',
  errBadStatus: 'Неправильний статус',
  errNoItems: 'Не вибрано документів',
  errNoNote: 'Напишіть, що потрібно пояснити',
  fallbackDocument: 'Документ',
  fallbackInvoice: 'Рахунок постачальника',
  refresh: 'Оновити',
  onlyForAccountants: 'Цей список – у панелі бухгалтера. Ваші документи та їхні статуси є в:',
  myDocuments: 'Мої документи',
} as const

/** Powiadomienia w dzwonku i push. */
export const FLOW_NOTIFY = {
  newTitle: (n: number, company: string) =>
    n === 1 ? `Новий документ від клієнта: ${company}` : `Нові документи від клієнта (${n}): ${company}`,
  newBody: (source: FlowSource, name: string | null, n: number) =>
    `${FLOW_SOURCE_LABELS[source]}${name ? ` · ${name}` : ''}${n > 1 ? ` (та інші, разом ${n})` : ''}\nВідкрийте «Усі документи» і змініть статус після перегляду.`,
  ksefTitle: (n: number, company: string) => `Нові рахунки постачальників (${n}): ${company}`,
  /** Treść dymka push: bez nazw plików i banków (Chrome ocenia treść dymków pod kątem spamu). */
  newPushBody: (source: FlowSource) => `Джерело: ${FLOW_SOURCE_LABELS[source]}. Перевірте в «Усі документи».`,
  ksefPushBody: 'Перевірте в «Усі документи».',
  ksefBody: 'Рахунки постачальників чекають на перегляд в «Усі документи» (статус Отримано).',
  clarifyTitle: (name: string) => `Бухгалтер просить пояснення: ${name}`,
  clarifyBody: (note: string) => `«${note}»\nВідповідайте в «Мої документи» (Відповісти бухгалтеру).`,
  answerTitle: (name: string, company: string) => `Клієнт пояснив документ: ${name} (${company})`,
  statusTitle: (name: string, status: FlowStatus) => `${name}: ${FLOW_STATUS_LABELS[status].toLowerCase()}`,
} as const
