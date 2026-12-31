/**
 * Faktury z WhatsAppa i czatu MiSKi (prośba tekstem / głosem, protokół, zdjęcie): wszystko, co zależy od kraju.
 * Wersja PL. Wersje SK i UA różnią się tylko tym plikiem i invoice-wa-country.ts – reszta kodu jest wspólna.
 * Bez importów serwerowych (używane też w testach i czystych funkcjach).
 */
import { APP_LOCALE, APP_TIME_ZONE, CURRENCY_SYMBOL, HOME_CURRENCY, SIMPLE_VAT_RATES } from '@/lib/country'

export const IW_COUNTRY = 'UA'
export const IW_LOCALE = 'uk-UA'
export const IW_TZ = APP_TIME_ZONE
export const IW_CURRENCY = 'UAH'
export const IW_CURRENCY_SYMBOL = 'грн'
/** Stawki VAT rozpoznawane z kwot i w odpowiedzi „VAT 8” (kolejność = pierwszeństwo). */
export const IW_VAT_RATES = [20, 14, 7, 0]
/** Kod stawki 0% w fakturze krajowej. */
export const IW_ZERO_CODE = '0'
/** Stawka, gdy nikt jej nie podał i nie ma historii nabywcy. */
export const IW_DEFAULT_VAT = 20
/** Mechanizm podzielonej płatności powyżej tej kwoty brutto (null = nie dotyczy kraju). */
export const IW_SPLIT_THRESHOLD: number | null = null
/** Czy po „TAK” faktura idzie do KSeF (tylko PL). */
export const IW_KSEF = false
/** Słowa formy prawnej pomijane przy porównywaniu nazw kontrahentów. */
export const IW_LEGAL_WORDS = [
  'тов',
  'фоп',
  'пп',
  'пат',
  'ат',
  'прат',
  'тзов',
  'компанія',
  'фірма',
  'проєкт',
  'проект',
  'в',
  'у',
  'на',
  'до',
  'вул',
  // nazwy polskie i łacińskie
  'sp',
  'z',
  'o',
  'oo',
  'spolka',
  'ograniczona',
  'odpowiedzialnoscia',
  'sa',
  'sk',
  'ska',
  'spj',
  'jawna',
  'komandytowa',
  'akcyjna',
  'cywilna',
  'sc',
  'ppuh',
  'phu',
  'fhu',
  'puh',
  'firma',
  'uslugi',
  'uslugowa',
  'handlowa',
  'budowa',
  'inwestycja',
  'obiekt',
  'osiedle',
  'projekt',
  'i',
  'w',
  'na',
  'do',
  'ul',
]

const plural = (n: number, one: string, few: string, many: string) => {
  const d = n % 10
  const h = n % 100
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many
}

export const iwMoney = (n: number, currency = IW_CURRENCY) =>
  `${n.toLocaleString(IW_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')} ${currency === IW_CURRENCY ? IW_CURRENCY_SYMBOL : currency}`

/**
 * Wystawca i nabywca w prośbie o fakturę („wystaw z Zefira fakturę dla firmy X”). Tekst po normalizacji
 * (małe litery, bez ogonków). `from` – fragment z nazwą wystawcy, `buyer` – początek części o nabywcy.
 */
export const IW_ISSUER = {
  from: /(?:^|\s)(?:від|з|із|зі|od|z)\s+(?:фірми\s+|компанії\s+|тов\s+|фоп\s+)?(.{2,60}?)(?=\s+(?:рахунок|рахунку|фактуру|інвоис|для|за|на суму|сума|fakture|dla)(?:\s|$)|[,.;:]|$)/,
  buyer: /(?:^|\s)(?:для|покупець|покупцю|dla)\s/,
}

/** Odpowiedzi na szkic (tekst po normalizacji). */
/** Samo „tak” / „ok” (bez słowa „wystaw”, „zatwierdzam”…) – po 30 minutach od pytania nie wystawia faktury. */
export const IW_BARE_YES = /^(так|да|ок|окей|tak|ok|okej)$/
export const IW_BARE_YES_MAX_MS = 30 * 60_000

export const IW_REPLY = {
  yes: /^(так|ок|окей|ok|вистав|виставляи|підтверджую|згода|tak|wystaw)( (рахунок|будь ласка|вистав))?$/,
  noKsef: /$^/,
  no: /^(ні|нi|скасуи|скасувати|видали|відхили|не виставляи|nie|anuluj)( (чернетку|рахунок))?$/,
  vat: /^(?:пдв|ставка(?: пдв)?|vat)\s*:?\s*(20|14|7|0)\s*%?$/,
  due: /^(?:термін|термін оплати|оплата|termin)\s*:?\s*(\d{1,3})\s*(?:днів|дні|день|dni)?$/,
  project: /^(?:про[еє]кт|projekt)\s*:?\s*(.+)$/,
  projectNone: /^(немає|без про[еє]кту|видали|ні|brak)$/,
  projectNew: /^(?:новии|новий|додаи|створи|nowy)\s*:?\s*(.+)$/,
  /** Nazwa nowego projektu z oryginalnego tekstu (wielkie litery, ogonki) */
  projectNewOriginal: /^\s*(?:про[еє]кт|projekt)\s*:?\s*(?:нови[йи]|дода[йи]|створи|nowy)\s*:?\s*(.+)$/i,
  issueDate: /^(?:дата виставлення|data wystawienia)\s*:?\s*(.+)$/,
  saleDate: /^(?:дата|дата продажу|дата акту|data)\s*:?\s*(.+)$/,
  today: /^(сьогодні|dzis|dzisiaj)$/,
  /** „NIP 1234567890” – uzupełnienie nabywcy w szkicu */
  buyerId: /^(?:код|єдрпоу|едрпоу|рнокпп|іпн|nip)\s*:?\s*([0-9][0-9 -]{6,12}[0-9])$/,
}

export const IW_T = {
  // podsumowanie szkicu (WhatsApp)
  draftTitleProtocol: 'Чернетка рахунку з акту',
  draftTitle: 'Чернетка рахунку',
  buyer: 'Покупець',
  idLabel: 'код',
  unknownBuyer: 'невідомий',
  moreItems: (n: number) => `• … і ще ${n} ${plural(n, 'позиція', 'позиції', 'позицій')}`,
  net: 'Нетто',
  vat: 'ПДВ',
  gross: 'Брутто',
  issueDate: 'Дата виставлення',
  saleDate: 'Дата продажу',
  due: 'термін оплати',
  days: 'дн.',
  splitPayment: '',
  project: 'Проєкт',
  projectRecognized: (how: string) => `розпізнано ${how}`,
  projectSuggest: (name: string) =>
    `об'єкта «${name}» немає в списку проєктів – створіть його відповіддю *ПРОЄКТ НОВИЙ ${name}*`,
  projectUnknown: (options: string[]) =>
    `не розпізнала${options.length ? ` – ваші проєкти: ${options.join(', ')}` : ''}`,
  nextNumber: 'Номер після виставлення',
  dateFixHint: 'Якщо це помилка, напишіть *ДАТА дд.мм.рррр* з правильною датою, і я виправлю дату продажу в рахунку.',
  replyHeader: 'Напишіть:',
  replyYes: (dateQuestion: boolean) =>
    dateQuestion ? '*ТАК* – дата правильна, виставлю рахунок' : '*ТАК* – виставлю рахунок',
  replyYesNoKsef: '',
  replyNo: '*НІ* – видалю чернетку',
  replyBuyerId: '*КОД 12345678* (ЄДРПОУ) або *КОД 1234567890* (РНОКПП) – допишу код покупця',
  replyProjectChange: 'Зміна проєкту: *ПРОЄКТ назва*, *ПРОЄКТ НОВИЙ назва* або *ПРОЄКТ НЕМАЄ*',
  replyProjectSet: 'Призначити проєкт: *ПРОЄКТ назва* або створити новий: *ПРОЄКТ НОВИЙ назва*',
  replyFixes: (dateQuestion: boolean) =>
    `Виправлення: *ПДВ 20*, *ТЕРМІН 30* (днів)${dateQuestion ? ', *ДАТА дд.мм.рррр*' : ''} або в застосунку:`,

  // podsumowanie szkicu (czat w aplikacji)
  appDraftIntro: (company: string) => `Я підготувала **чернетку рахунку** в компанії ${company} (ще не виставлений):`,
  appDraftFooter: (link: string) => `Перевірте чернетку й виставте її кнопкою «Виставити»: ${link}`,
  manyIntro: (n: number, company: string, b: (t: string) => string) =>
    `Я підготувала ${b(`${n} ${plural(n, 'чернетку рахунку', 'чернетки рахунків', 'чернеток рахунків')}`)} в компанії ${company} (ще не виставлені):`,
  manyBuyer: 'Покупець',
  manyMoreItems: (n: number) => ` (+${n} поз.)`,
  manyProject: (name: string | null) => (name ? `, проєкт: ${name}` : ', без проєкту'),
  manyOpen: 'відкрити чернетку',
  manyTotal: 'Разом',
  manyFooterWa: 'Чернетки перевірите й виставите в застосунку (кнопка «Виставити» в кожній чернетці).',
  manyFooterApp:
    'Перевірте чернетки й виставте кожну кнопкою «Виставити». Проєкт призначите в чернетці, якщо я його не розпізнала.',
  notPrepared: (list: string) => `Не підготувала: ${list}`,
  invoiceN: (i: number) => `Рахунок ${i}`,
  noNet: 'немає суми нетто',

  // ostrzeżenia w szkicu
  noBuyerId:
    'Не знаю коду покупця – напишіть *КОД 12345678* (ЄДРПОУ або РНОКПП) або допишіть його в застосунку перед виставленням.',
  buyerByName: (id: string) => `Покупця знайшла за назвою в попередніх рахунках (код ${id}).`,
  buyerFromRegistry: (name: string) => `Дані покупця з реєстру: ${name}.`,
  buyerNotInRegistry: (id: string) => `Код ${id} не знайдено в реєстрі – перевірте його перед виставленням.`,
  buyerIdInvalid: (id: string) =>
    `Код ${id} не схожий на правильний ЄДРПОУ (8 цифр) чи РНОКПП (10 цифр) – перевірте його.`,
  vatFromHistory: (rate: number) => `Ставка ПДВ ${rate}% як у попередніх рахунках для цього покупця.`,
  vatDefault: 'Ставка ПДВ 20% (основна) – перевірте, чи не інша (14% або 7%). Змінити: *ПДВ 14*.',
  vatWarningPrefix: 'Ставка ПДВ',
  // faktury zagraniczne / walutowe
  rateFetched: (cur: string, rate: number, _table: string, date: string) =>
    `Курс ${cur} ${rate} (НБУ на ${date.split('-').reverse().join('.')}).`,
  rateMissing: (cur: string) => `Не вдалося отримати курс ${cur} НБУ – введіть курс у застосунку перед виставленням.`,
  docLanguage: (label: string) => `Мова рахунку: ${label}.`,
  viesValid: (id: string, name: string | null) => `VAT-номер ЄС ${id} дійсний у VIES${name ? ` (${name})` : ''}.`,
  viesInvalid: (id: string) => `VAT-номер ЄС ${id} НЕДІЙСНИЙ у VIES – перевірте номер покупця.`,
  viesUnavailable: 'VIES тимчасово недоступний – перевірте VAT-номер у застосунку перед виставленням.',
  zeroNotAuto:
    'Ставку 0% для покупця з-за кордону автоматично не ставлю – напишіть, це експорт товарів чи послуга нерезиденту.',
  needsAccountant: (type: string, reasons: string[]) =>
    `Вид операції: ${type}. Перед виставленням його має підтвердити бухгалтер у застосунку${reasons.length ? `: ${reasons.join(' ')}` : '.'}`,
  noBankAccount: 'У компанії немає банківського рахунку в застосунку – рахунок буде без номера рахунку для оплати.',
  externalInvoicing:
    'Компанія позначена як така, що виставляє рахунки в іншій програмі – номер продовжить її нумерацію.',
  projectNotFoundPrefix: 'Не знайшла проєкт',
  projectNotFound: (name: string) =>
    `Не знайшла проєкт «${name}» у списку проєктів – можна створити його одним кліком і призначити йому цей рахунок.`,
  readingUncertain: 'Акт прочитано неточно – перевірте суми.',
  duplicatePrefix: 'Можливий дубль',
  duplicate: (label: string, date: string, gross: string) =>
    `Можливий дубль: для цього покупця вже є рахунок ${label} від ${date} на ту саму суму (${gross} брутто). Напишіть *ТАК*, лише якщо це точно новий продаж.`,
  draftLabel: 'чернетка',
  noItems: 'В акті не знайшла сум для рахунку',
  saveFailed: 'Не вдалося зберегти чернетку',
  protocolNotes: (date: string | null, contract: string | null, site: string | null, period: string | null) =>
    [
      `На підставі акту приймання робіт${date ? ` від ${date}` : ''}`,
      contract ? `договір № ${contract}` : null,
      site ? `об'єкт: ${site}` : null,
      period,
    ]
      .filter(Boolean)
      .join(', '),
  protocolNotesDate: (date: string) => `від ${date}`,
  periodRange: (from: string, to: string) => `період ${from}–${to}`,
  periodTo: (to: string) => `до ${to}`,
  contractNote: (nr: string) => `Договір № ${nr}`,
  contractProject: (nr: string) => `Договір ${nr}`,

  // projekt
  projectByContract: (nr: string) => `за номером договору ${nr}`,
  projectBySite: (site: string) => `за об'єктом «${site}»`,
  projectByItems: "за назвою об'єкта в тексті позиції",
  projectByHistory: 'за попередніми рахунками для цього покупця',
  projectOnly: 'як єдиний проєкт цього покупця',
  projectChosen: 'вибраний вами',
  projectCreated: 'новий, створений вами',
  draftNotFound: 'Не знайшла чернетки',
  draftIssuedProject: 'Цей рахунок уже виставлено – проєкт зміните в застосунку',
  draftIssued: 'Цей рахунок уже виставлено',
  projectMissing: 'Не знайшла цього проєкту',
  projectCreateFailed: (msg: string) => `Не вдалося створити проєкт: ${msg}`.trim(),
  projectAmbiguous: (name: string, names: string[]) =>
    `Не знайшла однозначно проєкт «${name}».${names.length ? ` Ваші проєкти: ${names.join(', ')}.` : ''} Можна створити новий: ПРОЄКТ НОВИЙ ${name}`,
  siteAddress: (a: string) => `Адреса об'єкта: ${a}`,

  // data wystawienia i daty protokołu
  issueDateNote: 'Дата виставлення',
  issueAsSale: (date: string, month: number) =>
    `Дата виставлення ${date} (як дата продажу), тож рахунок отримає наступний номер за ${MONTHS[month] ?? 'попередній місяць'}.`,
  issueAsLast: (date: string, last: string) =>
    `Дата виставлення ${date}, як в останнього рахунку ${last} – раніше не можна, бо номери мають іти за датами.`,
  issueToday: (last: string, lastDate: string, month: number) =>
    `Дата виставлення сьогоднішня: у цій нумерації вже є рахунок ${last} від ${lastDate}, тож цей не можна виставити датою чи номером за ${MONTHS[month] ?? 'попередній місяць'}.`,
  dateWarning: 'Перевірте дату акту',
  dateProtocol: 'Акт має дату',
  datePeriodEnd: 'Період робіт в акті закінчується',
  daysAgo: (n: number) => `${n} ${plural(n, 'день', 'дні', 'днів')} тому`,
  monthAgo: 'приблизно місяць тому',
  monthsAgo: (m: number) => `приблизно ${m} ${plural(m, 'місяць', 'місяці', 'місяців')} тому`,
  dateOld: (what: string, date: string, when: string) =>
    `${what} ${date}, тобто ${when}. Ця дата точно правильна? Можливо, дані скопійовано зі старішого акту.`,
  dateFuture: (what: string, date: string) => `${what} ${date}, це дата в майбутньому. Вона точно правильна?`,
  dateOrder: (date: string, periodTo: string) =>
    `акт має дату ${date}, а період робіт закінчується пізніше (${periodTo}). Дати правильні?`,

  // wystawienie
  noDraft: 'Не знайшла чернетки рахунку.',
  alreadyIssued: (nr: string) => `Рахунок ${nr} уже виставлено.`.replace('  ', ' '),
  cannotIssue: (errs: string) => `Не можу виставити: ${errs}. Виправте чернетку в застосунку.`,
  invalidBuyerId: 'Код покупця неправильний – виправте його в застосунку.',
  issueDateHint: '\nНапишіть *ДАТА ВИСТАВЛЕННЯ СЬОГОДНІ* або *ДАТА ВИСТАВЛЕННЯ дд.мм.рррр*, а потім *ТАК*.',
  issueDateErrorStart: 'Не можна виставити рахунок з датою',
  issueFailed: (err: string, hint: string) => `Не вдалося виставити: ${err}${hint}`,
  issued: (nr: string, buyer: string, gross: string) =>
    `✅ Виставлено рахунок *${nr}* для ${buyer} на ${gross} брутто.`,
  issuedNoKsef: '',
  issuedNoKsefPermission: '',
  issuedNoKsefBatch: '',
  noKsefIntegration: '',
  ksefAccepted: (nr: string) => nr,
  ksefProcessing: '',
  ksefError: (msg: string) => msg,
  ksefFailed: (msg: string) => msg,
  ksefNotSent: '',
  linkApp: (url: string) => `📄 Рахунок у застосунку: ${url}`,
  linkClient: (url: string) => `🔗 Посилання для клієнта (перегляд і PDF для завантаження): ${url}`,

  // odpowiedzi WhatsApp (akcja protokołu i potwierdzeń)
  noPermission: (company: string) =>
    `У вас немає прав виставляти рахунки в компанії ${company}. Попросіть власника про доступ.`,
  noPermissionNow: 'У вас уже немає прав виставляти рахунки в цій компанії.',
  protocolFileType: 'Надішліть акт як PDF або фото (JPG, PNG).',
  protocolAttachNotFound: (err: string) =>
    `❓ ${err} Перевірте номер або додайте акт у застосунку (рахунок → Вкладення).`,
  protocolAttached: (label: string) => `📎 Додала акт до рахунку ${label}.`,
  protocolInvoiceNotFound: (nr: string) => `Не знайшла рахунку продажу ${nr}.`,
  protocolFileSaveFailed: (msg: string) => `Не вдалося зберегти файл: ${msg}`,
  protocolReading: (company: string) =>
    `📄 Маю акт для компанії ${company}. Читаю його і за хвилину надішлю чернетку рахунку на підтвердження.`,
  protocolReadFailed: '❌ Не вдалося прочитати акт. Спробуйте ще раз або додайте рахунок у застосунку.',
  protocolAiError: (err: string) => `❌ ${err}. Рахунок з акту можна додати в застосунку: Рахунки → Новий → «З акту».`,
  protocolNoItems:
    '❓ У цьому файлі не знайшла робіт чи сум для рахунку. Перевірте, чи це акт приймання, або виставте рахунок у застосунку.',
  draftFailed: (err: string) => `❌ Не вдалося підготувати рахунок: ${err}`,
  draftInApp: (link: string) => `Чернетка є в застосунку – виставте її там:\n${link}`,
  cancelled: '🗑️ Видалила чернетку рахунку. Нічого не виставлено.',
  cancelledGone: 'Чернетку вже видалено або виставлено в застосунку.',
  issuing: (_ksef: boolean) => '⏳ Виставляю рахунок…',
  issuingAlready: 'Цей рахунок уже виставляється.',
  /** Krótkie „ok” / „tak” długo po pytaniu (audyt K1-15): nie wystawiamy faktury bez wyraźnego potwierdzenia */
  confirmStale:
    '❓ Чернетка рахунку чекає вже понад 30 хвилин. Щоб виставити його, відповідайте «ВИСТАВИТИ», щоб видалити – «НІ».',
  buyerIdBad: (id: string) =>
    `❓ «${id}» не схожий на правильний ЄДРПОУ (8 цифр) чи РНОКПП (10 цифр). Перевірте й напишіть ще раз.`,
  photoFixInApp:
    'Чернетки рахунків із фото виправите в застосунку: Рахунки → Продажі → «З фото». Тут напишіть *ТАК* або *НІ*.',
  photoCancelled: (n: number) =>
    `🗑️ Видалила ${n === 1 ? 'чернетку рахунку' : `чернетки рахунків (${n})`}. Фото залишились у «Мої документи».`,
  photoBusy: 'Ці рахунки вже зберігаються.',
  photoSaving: (n: number, _ksef: boolean) => `⏳ Зберігаю ${n === 1 ? 'рахунок' : `рахунки (${n})`}…`,
  photoDone: 'Рахунки є в Рахунки → Продажі (виставлені).',

  // prośba tekstem / głosem (incoming.ts)
  preparing: (company: string) =>
    `Готую чернетку рахунку в компанії ${company}, за хвилину надішлю підсумок на підтвердження.`,
  noInvoicePermission: (company: string) =>
    `У вас немає прав виставляти рахунки в компанії ${company}. Попросіть власника про доступ до рахунків у «Доступи компанії».`,
  whichCompany:
    'Не знаю, в якій компанії виставити рахунок. Допишіть назву компанії в повідомлення або перевірте, чи ваш номер прив’язаний до компанії в застосунку.',
}

const MONTHS_GEN = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
]
const MONTH_ADJ = [
  'styczniowy',
  'lutowy',
  'marcowy',
  'kwietniowy',
  'majowy',
  'czerwcowy',
  'lipcowy',
  'sierpniowy',
  'wrześniowy',
  'październikowy',
  'listopadowy',
  'grudniowy',
]

const MONTHS = [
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
