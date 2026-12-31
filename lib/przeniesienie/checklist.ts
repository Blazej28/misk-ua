import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
/**
 * Panel Bomba – przenoszenie danych ze starego biura.
 * Lista rzeczy do przejęcia od poprzedniego biura (checklista migracji) dopasowana do formy firmy,
 * bez bazy i bez AI: z niej ekran robi listę, postęp i pytania MiSKi „A czy masz…?”.
 */

export const MIGRATION_STATUSES = ['todo', 'have', 'asked', 'na'] as const
export type MigrationStatus = (typeof MIGRATION_STATUSES)[number]

export const MIGRATION_WHO = ['old_office', 'us'] as const
export type MigrationWho = (typeof MIGRATION_WHO)[number]

export const STATUS_LABEL: Record<MigrationStatus, string> = {
  todo: 'перевірити',
  have: 'є',
  asked: 'запитано',
  na: 'не стосується',
}

export const WHO_LABEL: Record<MigrationWho, string> = {
  old_office: 'робить попередній бухгалтер',
  us: 'робимо ми',
}

export type MigrationGroup = 'start' | 'firma' | 'sprzedaz' | 'ksiegi' | 'kadry' | 'umowy'

export const GROUP_LABEL: Record<MigrationGroup, string> = {
  start: 'На початок',
  firma: 'Компанія, ЄСВ і податки',
  sprzedaz: 'Рахунки, контрагенти та банк',
  ksiegi: 'Облік і майно',
  kadry: 'Працівники та зарплата',
  umowy: 'Договори та страхування',
}

export const GROUP_ORDER: MigrationGroup[] = ['start', 'firma', 'sprzedaz', 'ksiegi', 'kadry', 'umowy']

/** Forma firmy, od której zależy lista. */
export interface MigrationProfile {
  /** Czy wiadomo cokolwiek o formie firmy (gdy nie – pokazujemy wszystko) */
  known: boolean
  /** Jednoosobowa działalność (KPiR albo ryczałt) */
  jdg: boolean
  kpir: boolean
  ryczalt: boolean
  /** Księgi rachunkowe (pełna księgowość) */
  pelna: boolean
  cit: boolean
  pit: boolean
  vat: boolean
}

export interface MigrationItem {
  key: string
  group: MigrationGroup
  title: string
  /** Pytanie MiSKi, gdy pozycja jest jeszcze do sprawdzenia */
  question: string
  /** Co dokładnie zebrać (krótko) */
  hint: string
  /** Gdzie w MiSK to wprowadzić */
  href: string
  hrefLabel: string
  /** Pozycja z wyborem „kto robi” (stara księgowa czy my) */
  askWho?: boolean
  /** Dla jakiej formy firmy (brak = każda) */
  when?: (p: MigrationProfile) => boolean
}

const jdg = (p: MigrationProfile) => !p.known || p.jdg || p.kpir || p.ryczalt
const kpirOnly = (p: MigrationProfile) => !p.known || (p.kpir && !p.ryczalt)
const books = (p: MigrationProfile) => !p.known || p.kpir || p.ryczalt
const full = (p: MigrationProfile) => !p.known || p.pelna
const vat = (p: MigrationProfile) => !p.known || p.vat
const pit = (p: MigrationProfile) => !p.known || p.pit || p.jdg
const cit = (p: MigrationProfile) => !p.known || p.cit

export const MIGRATION_ITEMS: MigrationItem[] = [
  {
    key: 'protokol',
    group: 'start',
    title: 'Акт передачі документів від попередньої бухгалтерії',
    question: 'Чи попередня бухгалтерія передала документи за актом? Складемо його одразу в MiSK.',
    hint: 'Дата, період документів, перелік із формою (папір або електронно), підписи обох сторін.',
    href: '/companies/protokoly-przekazania',
    hrefLabel: 'Protokoły przekazania',
  },
  {
    key: 'pelnomocnictwa',
    group: 'start',
    title: 'Доступи: КЕП, Електронний кабінет платника, довіреність',
    question: 'Чи клієнт уже надав доступи новому бюро, а попереднє бюро їх втратило?',
    hint: 'Чинні КЕП директора та бухгалтера, доступ до Електронного кабінету, повідомлення про надання інформації щодо КЕП, довіреність на подання звітності; відкликання доступів попереднього бюро.',
    href: '/companies',
    hrefLabel: 'Dane firmy',
  },
  {
    key: 'dane_jdg',
    group: 'firma',
    title: 'Дані ФОП: виписка з ЄДР, система оподаткування, ПДВ, рахунки',
    question: 'Чи маєте актуальну виписку з ЄДР і чи відомо, яка система оподаткування діє цього року?',
    hint: 'Виписка з ЄДР, витяг з реєстру платників єдиного податку (група та ставка), витяг з реєстру платників ПДВ, банківські рахунки, зареєстровані РРО або ПРРО.',
    href: '/companies',
    hrefLabel: 'Dane firmy',
    when: jdg,
  },
  {
    key: 'dane_spolki',
    group: 'firma',
    title: 'Документи товариства: виписка з ЄДР, статут, учасники, директор',
    question: 'Чи маєте статут, виписку з ЄДР і перелік учасників із частками?',
    hint: 'Статут зі змінами, виписка з ЄДР, перелік учасників, рішення за останній рік, структура власності та кінцеві бенефіціарні власники.',
    href: '/client/contracts',
    hrefLabel: 'Umowy firmy',
    when: full,
  },
  {
    key: 'zus_ulgi',
    group: 'firma',
    title: 'ЄСВ: сплачені внески та стан розрахунків',
    question: 'Чи немає боргу з ЄСВ? Чи має клієнт право не платити внесок за себе?',
    hint: 'Сплачений ЄСВ за цей рік, підстава для звільнення (наприклад, пенсіонер або найманий працівник), стан розрахунків з Електронного кабінету.',
    href: '/tax-obligations',
    hrefLabel: 'Podatki i składki',
    when: jdg,
  },
  {
    key: 'pit_rok',
    group: 'firma',
    title: 'Декларація ФОП за попередній рік із квитанцією № 2',
    question: 'Чи маєте декларацію за попередній рік із квитанцією № 2? Хто подає її за рік, який закінчується?',
    hint: 'Декларація платника єдиного податку або декларація про майновий стан і доходи, додаток з ЄСВ, квитанції № 1 і № 2.',
    href: '/tax-obligations',
    hrefLabel: 'Podatki i składki',
    askWho: true,
    when: pit,
  },
  {
    key: 'cit_rok',
    group: 'firma',
    title: 'Декларація з податку на прибуток або єдиного податку за попередній рік',
    question: 'Чи маєте декларацію за попередній рік із квитанцією № 2 і розрахунок збитків минулих років?',
    hint: 'Декларація з додатками та квитанцією № 2, від’ємний об’єкт оподаткування минулих років, рішення про незастосування різниць.',
    href: '/ksiegowosc/sprawozdania',
    hrefLabel: 'Sprawozdania i CIT',
    askWho: true,
    when: cit,
  },
  {
    key: 'jpk_v7',
    group: 'firma',
    title: 'Декларації з ПДВ за цей рік, від’ємне значення та реєстрація накладних',
    question: 'Чи маєте декларації з ПДВ із квитанціями? Чи є від’ємне значення до перенесення?',
    hint: 'Декларації з додатками та квитанціями за кожний місяць, рядок 21 останньої декларації, стан рахунку в СЕА, незареєстровані та заблоковані податкові накладні.',
    href: '/invoices/vat',
    hrefLabel: 'Rejestry VAT',
    when: vat,
  },
  {
    key: 'faktury',
    group: 'sprzedaz',
    title: 'Рахунки, акти та накладні з попередньої програми',
    question: 'Чи маєте вивантаження продажів і закупівель зі старої програми? Найкраще CSV або Excel.',
    hint: 'CSV або Excel із програми обліку чи PDF; неоплачені рахунки (хто кому винен).',
    href: '/invoices/import',
    hrefLabel: 'Przenieś z innego programu',
  },
  {
    key: 'kontrahenci',
    group: 'sprzedaz',
    title: 'Контрагенти та прайс (товари, послуги)',
    question: 'Чи маєте перелік контрагентів або прайс зі старої програми?',
    hint: 'CSV або Excel із контрагентами (назва, ЄДРПОУ або РНОКПП, ІПН, адреса) та з товарами й послугами.',
    href: '/invoices/import',
    hrefLabel: 'Przenieś z innego programu',
  },
  {
    key: 'bank',
    group: 'sprzedaz',
    title: 'Банківські виписки з початку року',
    question: 'Чи маєте банківські виписки з початку року (CSV, Excel або PDF)?',
    hint: 'Виписки за всіма рахунками, також валютними; касова книга, якщо компанія має касу.',
    href: '/invoices/bank',
    hrefLabel: 'Wyciągi bankowe',
  },
  {
    key: 'kpir',
    group: 'ksiegi',
    title: 'Облік доходів (і витрат) за цей рік',
    question: 'Чи маєте облік доходів, а на загальній системі також витрат, із початку року?',
    hint: 'Облік доходів ФОП наростаючим підсумком (Excel, PDF або виписка з Електронного кабінету), дані РРО чи ПРРО, сплачені авансові внески.',
    href: '/ksiegi',
    hrefLabel: 'KPiR',
    when: books,
  },
  {
    key: 'remanent',
    group: 'ksiegi',
    title: 'Інвентаризація залишків на початок року',
    question: 'Чи компанія має товари? Потрібні будуть залишки на 1 січня.',
    hint: 'Інвентаризаційний опис на початок року (кількість і вартість), первинні документи на товар.',
    href: '/invoices/warehouse/remanent',
    hrefLabel: 'Remanent',
    when: kpirOnly,
  },
  {
    key: 'plan_kont',
    group: 'ksiegi',
    title: 'Робочий план рахунків та облікова політика',
    question: 'Чи маєте робочий план рахунків зі старої програми та наказ про облікову політику?',
    hint: 'План рахунків (CSV або Excel), наказ про облікову політику, метод амортизації та оцінки запасів.',
    href: '/ksiegowosc',
    hrefLabel: 'Pełna księgowość',
    when: full,
  },
  {
    key: 'zois_bo',
    group: 'ksiegi',
    title: 'Оборотно-сальдова відомість як початкові залишки',
    question: 'Чи маєте оборотно-сальдову відомість на кінець року? Із неї зробимо початкові залишки.',
    hint: 'Оборотно-сальдова відомість на 31.12 (Excel, CSV або PDF) – залишки за всіма рахунками.',
    href: '/ksiegowosc',
    hrefLabel: 'Pełna księgowość',
    when: full,
  },
  {
    key: 'ksiegi_rok',
    group: 'ksiegi',
    title: 'Проводки за поточний рік (журнал операцій)',
    question: 'Чи цього року попередня бухгалтерія вже вела облік? Потрібен журнал операцій до місяця передачі.',
    hint: 'Журнал операцій за поточний рік та оборотно-сальдова відомість на кінець останнього закритого місяця.',
    href: '/ksiegowosc',
    hrefLabel: 'Pełna księgowość',
    when: full,
  },
  {
    key: 'sprawozdanie',
    group: 'ksiegi',
    title: 'Фінансова звітність за минулий рік – хто складає?',
    question: 'Хто складає фінансову звітність за минулий рік: попередній бухгалтер чи ми?',
    hint: 'Баланс, звіт про фінансові результати (форми № 1 і № 2 або 1-м і 2-м), примітки, квитанції про подання.',
    href: '/ksiegowosc/sprawozdania',
    hrefLabel: 'Sprawozdania i CIT',
    askWho: true,
    when: full,
  },
  {
    key: 'srodki_trwale',
    group: 'ksiegi',
    title: 'Основні засоби та МШП (облік зі зносом)',
    question: 'Чи компанія має основні засоби? Потрібен облік із нарахованим зносом.',
    hint: 'Відомість основних засобів (Excel або PDF): первісна вартість, дата введення, строк використання, знос до дня передачі.',
    href: '/ksiegi/srodki-trwale',
    hrefLabel: 'Środki trwałe i wyposażenie',
  },
  {
    key: 'leasingi',
    group: 'ksiegi',
    title: 'Лізинг і транспорт',
    question: 'Чи компанія має лізинг або автомобілі? Потрібні договори та графіки.',
    hint: 'Договори лізингу з графіками, свідоцтва про реєстрацію, подорожні листи або облік пробігу.',
    href: '/client/leases',
    hrefLabel: 'Leasingi',
  },
  {
    key: 'pracownicy',
    group: 'kadry',
    title: 'Працівники та виконавці: договори й особові справи',
    question: 'Чи компанія має найманих людей? Потрібні договори, накази та повідомлення про прийняття.',
    hint: 'Трудові договори та договори ЦПХ, накази, повідомлення ДПС про прийняття на роботу, особові справи, медогляди та інструктажі з охорони праці, військовий облік.',
    href: '/hr/employees',
    hrefLabel: 'Pracownicy',
  },
  {
    key: 'listy_plac',
    group: 'kadry',
    title: 'Зарплатні відомості та об’єднана звітність з початку року',
    question: 'Чи маєте зарплатні відомості та звітність з ЄСВ, ПДФО і військового збору з січня?',
    hint: 'Розрахунково-платіжні відомості (PDF або Excel), податковий розрахунок з додатками (Д1, 4ДФ) і квитанціями.',
    href: '/hr/employees',
    hrefLabel: 'Pracownicy',
  },
  {
    key: 'umowy_stale',
    group: 'umowy',
    title: 'Постійні договори та регулярні послуги',
    question: 'Чи компанія має постійні договори: оренда, абонентська плата, контракти з клієнтами?',
    hint: 'Договори оренди, абонементи (телефон, інтернет, комунальні), договори регулярних послуг, договори з ключовими клієнтами.',
    href: '/client/contracts',
    hrefLabel: 'Umowy firmy',
  },
  {
    key: 'polisy',
    group: 'umowy',
    title: 'Договори страхування (поліси)',
    question: 'Чи маєте поліси компанії (автоцивілка, КАСКО, майно, відповідальність)?',
    hint: 'Поліси зі строком дії та внеском; MiSK нагадає про поновлення.',
    href: '/insurance',
    hrefLabel: 'Moje polisy',
  },
]

export const ITEM_BY_KEY: Record<string, MigrationItem> = Object.fromEntries(MIGRATION_ITEMS.map(i => [i.key, i]))

/** Pozycje dla formy firmy, w kolejności grup. */
export function itemsFor(p: MigrationProfile): MigrationItem[] {
  const list = MIGRATION_ITEMS.filter(i => !isPlOnlyPath(i.href) && (!i.when || i.when(p)))
  return GROUP_ORDER.flatMap(g => list.filter(i => i.group === g))
}

export interface ItemState {
  status: MigrationStatus
  who: MigrationWho | null
  note: string | null
  files: number
}

/** Stan pozycji: wgrany plik oznacza „mam”, chyba że ktoś ustawił inaczej. */
export function itemState(
  key: string,
  saved: { status?: string | null; who?: string | null; note?: string | null } | undefined,
  files: number,
): ItemState {
  const raw = (saved?.status ?? 'todo') as MigrationStatus
  const status: MigrationStatus = !MIGRATION_STATUSES.includes(raw)
    ? 'todo'
    : raw === 'todo' && files > 0
      ? 'have'
      : raw
  const who = MIGRATION_WHO.includes(saved?.who as MigrationWho) ? (saved!.who as MigrationWho) : null
  return { status, who, note: saved?.note ?? null, files }
}

/** Pozycja zamknięta: mam albo nie dotyczy; przy „kto robi” wystarczy wybór osoby. */
export function isDone(item: MigrationItem, s: ItemState): boolean {
  if (s.status === 'have' || s.status === 'na') return true
  return !!item.askWho && s.who === 'old_office' && s.status !== 'todo'
}

export function progress(items: MigrationItem[], states: Record<string, ItemState>) {
  const done = items.filter(i => isDone(i, states[i.key] ?? itemState(i.key, undefined, 0))).length
  return { done, total: items.length, pct: items.length ? Math.round((done / items.length) * 100) : 0 }
}

/** Pytania MiSKi „A czy masz…?” – pierwsze pozycje jeszcze do sprawdzenia, w kolejności listy. */
export function nextQuestions(items: MigrationItem[], states: Record<string, ItemState>, n = 3): MigrationItem[] {
  return items.filter(i => (states[i.key]?.status ?? 'todo') === 'todo').slice(0, n)
}

/** Treść prośby do starego biura (pozycje „poproszone”), do skopiowania do maila. */
export function requestText(
  items: MigrationItem[],
  states: Record<string, ItemState>,
  companyName: string | null | undefined,
): string {
  const asked = items.filter(i => states[i.key]?.status === 'asked')
  if (!asked.length) return ''
  const lines = asked.map((i, n) => `${n + 1}. ${i.title}: ${i.hint}`)
  return [
    'Доброго дня!',
    '',
    `У зв’язку з передачею бухгалтерського обслуговування${companyName ? ` компанії ${companyName}` : ''} просимо передати:`,
    '',
    ...lines,
    '',
    'Найкраще в електронному вигляді (файли XML, Excel, PDF). Дякуємо.',
  ].join('\n')
}
