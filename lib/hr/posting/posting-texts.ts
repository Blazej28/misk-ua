/**
 * Направлення працівників на роботу за кордон – УСІ тексти й правила, що залежать від країни версії (UA).
 * У PL/SK цей файл інший, решта модуля (core.ts, reminders.ts, екран) спільна.
 *
 * Версія UA: Україна не в ЄС, тож довідки A1 немає. Замість неї відстежуємо довідку про застосовне законодавство
 * за двосторонньою угодою про соціальне забезпечення (якщо угода з країною є – видає Пенсійний фонд України)
 * та повідомлення про направлення в країні призначення. Для роботодавця з-поза ЄС у країні призначення зазвичай
 * потрібен ще й дозвіл на роботу для працівників – про це попередження на кожному пакеті.
 * Стан: грудень 2026. Програма готує дані й інструкцію – нічого не надсилає до установ.
 */
import type { A1Status, DeclarationStatus, PostingAlert, PostingKind, PostingSector } from './core'
import type { ReminderTier } from '@/lib/hr/documents/tiers'

export type FieldKey =
  | 'employer'
  | 'person'
  | 'birth'
  | 'citizenship'
  | 'idDoc'
  | 'address'
  | 'jobTitle'
  | 'dates'
  | 'workAddress'
  | 'client'
  | 'contact'
  | 'docsPlace'
  | 'sector'
  | 'a1'

export interface HostRule {
  code: string
  name: string
  declaration: string
  authority: string
  url: string
  when: string
  /** true – завжди; список галузей – лише в них; false – загального обов'язку немає */
  required: boolean | PostingSector[]
  steps: string[]
  fields: FieldKey[]
  onSite: string[]
  extras?: { sector: PostingSector; text: string }[]
  thirdCountry?: string
}

/** Країна, що направляє (версія застосунку). */
export const HOME = {
  country: 'UA',
  institution: 'Пенсійний фонд України',
  portal: 'Пенсійний фонд України',
  url: 'https://www.pfu.gov.ua',
  form: (k: PostingKind) => (k === 'multi_state' ? 'робота в кількох країнах' : 'направлений працівник'),
  formTitle: (k: PostingKind) =>
    k === 'multi_state'
      ? 'Довідка про застосовне законодавство – працівник, який постійно працює в кількох країнах (якщо це передбачає двостороння угода)'
      : 'Довідка про застосовне законодавство – направлений працівник (за двосторонньою угодою про соціальне забезпечення)',
  steps: (_k: PostingKind) => [
    'Перевірте, чи має Україна чинну угоду про соціальне забезпечення з країною призначення (перелік – на сайті Пенсійного фонду та Мінсоцполітики).',
    'Якщо угода є: зверніться до Пенсійного фонду України за довідкою про те, що працівник під час направлення залишається в українському соціальному страхуванні (форма і строки – за угодою).',
    'Перепишіть дані з картки «Дані для довідки» поруч (фірма, працівник, період, країна, приймаюча фірма, місце роботи).',
    'Номер і строк дії довідки внесіть сюди – MiSK нагадає, коли вона закінчується раніше за направлення.',
    'Якщо угоди немає: працівник, найімовірніше, підлягає страхуванню в країні призначення – оберіть «Не стосується» і уточніть порядок у бухгалтера.',
  ],
  conditions: [
    'Довідка A1 видається лише в ЄС/ЄЕЗ/Швейцарії – для роботодавця з України її немає.',
    'Строк направлення і умови визначає конкретна двостороння угода (часто до 24 місяців).',
    'Окремо від соцстрахування працівникові потрібне право на роботу в країні призначення (дозвіл, віза).',
  ],
  noA1Note: '',
}

const THIRD =
  'Роботодавець з України (поза ЄС): процедура інша, ніж для фірм з ЄС. Для працівників зазвичай потрібен дозвіл на роботу або віза країни призначення – перевірте на офіційному сайті країни перед виїздом.'

const HOST: HostRule[] = [
  {
    code: 'PL',
    name: 'Польща',
    declaration: 'Дозвіл на роботу для направленого іноземця (zezwolenie typu E) і повідомлення PIP',
    authority: 'Воєводське управління (дозвіл), Державна інспекція праці – PIP (повідомлення)',
    url: 'https://www.biznes.gov.pl',
    when: 'дозвіл – до початку роботи; повідомлення PIP – не пізніше дня початку надання послуг',
    required: true,
    steps: [
      'Польська фірма-замовник або ви подаєте заяву на дозвіл на роботу типу E (направлений іноземець) у воєводському управлінні за місцем роботи – онлайн через praca.gov.pl.',
      'Перевірте на pip.gov.pl, чи потрібно подати «Oświadczenie pracodawcy delegującego pracownika na terytorium RP».',
      'Номер дозволу / підтвердження внесіть сюди.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'idDoc', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
    onSite: ['Дозвіл на роботу та документ про право перебування.', 'Договір, табель робочого часу, документи про виплату – на вимогу PIP польською мовою.'],
    thirdCountry: THIRD,
  },
  {
    code: 'DE',
    name: 'Німеччина',
    declaration: 'Повідомлення в Meldeportal-Mindestlohn (Anmeldung, § 16 MiLoG / § 18 AEntG)',
    authority: 'Митниця – Generalzolldirektion (Finanzkontrolle Schwarzarbeit)',
    url: 'https://www.meldeportal-mindestlohn.de',
    when: 'до початку кожної послуги, німецькою мовою',
    required: ['construction', 'cleaning', 'transport', 'hospitality', 'care', 'agriculture', 'industry'],
    steps: [
      'Створіть обліковий запис фірми на meldeportal-mindestlohn.de.',
      'Оберіть «Anmeldung» для роботодавця з-за кордону та галузь.',
      'Внесіть працівників (прізвище, ім\'я, дата народження, громадянство), період і місце роботи, замовника.',
      'Вкажіть уповноваженого на отримання документів у Німеччині та місце зберігання документів.',
      'Надішліть і збережіть підтвердження (PDF) – номер внесіть сюди.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact', 'docsPlace', 'sector'],
    onSite: [
      'Довідка про соцстрахування (якщо є угода) і дозвіл на роботу / віза.',
      'Договір, облік робочого часу та документи про виплату – німецькою, у Німеччині весь час роботи.',
      'Копія повідомлення з Meldeportal.',
    ],
    extras: [{ sector: 'construction', text: 'Будівництво: реєстрація в SOKA-BAU (відпусткова каса) – окремо від Meldeportal.' }],
    thirdCountry: THIRD,
  },
  {
    code: 'AT',
    name: 'Австрія',
    declaration: 'Форма ZKO3 – повідомлення про направлення (Meldung einer Entsendung)',
    authority: 'Zentrale Koordinationsstelle (ZKO) Міністерства фінансів Австрії',
    url: 'https://www.bmf.gv.at/themen/betrugsbekaempfung/zentrale-koordinationsstelle.html',
    when: 'до початку роботи в Австрії',
    required: true,
    steps: [
      'Відкрийте форму ZKO3 на сайті ZKO (Міністерство фінансів Австрії).',
      'Внесіть дані фірми, контактної особи в Австрії, замовника, адресу об\'єкта.',
      'Додайте працівників: прізвище, ім\'я, дата народження, громадянство, період, робочий час, зарплата.',
      'Для працівників з-поза ЄС потрібен дозвіл AMS (Entsendebewilligung) – уточніть на usp.gv.at.',
      'Надішліть, збережіть підтвердження і внесіть номер сюди.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact', 'docsPlace'],
    onSite: [
      'Копія повідомлення ZKO3 і дозвіл AMS.',
      'Зарплатні документи німецькою або англійською: договір, розрахункові листи, підтвердження виплати, облік робочого часу.',
    ],
    extras: [{ sector: 'construction', text: 'Будівництво: додатково повідомлення до BUAK (www.buak.at).' }],
    thirdCountry: THIRD,
  },
  {
    code: 'CZ',
    name: 'Чехія',
    declaration: 'Oznámení o vyslání pracovníka (повідомлення про направлення)',
    authority: 'Міністерство праці Чехії (MPSV) / Державна інспекція праці (SÚIP)',
    url: 'https://www.mpsv.cz',
    when: 'не пізніше дня початку роботи в Чехії',
    required: true,
    steps: [
      'На mpsv.cz відкрийте електронну форму «Vysílání zahraničních pracovníků».',
      'Внесіть дані фірми, контактної особи, працівників, період, місце роботи і замовника.',
      'Для іноземців з-поза ЄС перевірте вимоги до дозволу на роботу (mpsv.cz).',
      'Надішліть і збережіть підтвердження.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
    onSite: ['Дозвіл на роботу / віза.', 'Договір, облік робочого часу і документи про виплату (на вимогу інспекції).'],
    thirdCountry: THIRD,
  },
  {
    code: 'SK',
    name: 'Словаччина',
    declaration: 'Oznámenie o vyslaní zamestnanca (повідомлення про направлення)',
    authority: 'Národný inšpektorát práce (Національна інспекція праці Словаччини)',
    url: 'https://www.ip.gov.sk',
    when: 'не пізніше дня початку роботи в Словаччині',
    required: true,
    steps: [
      'На ip.gov.sk відкрийте форму повідомлення про направлення (Vyslanie).',
      'Внесіть дані фірми, контактної особи, працівників, період, місце роботи і вид послуги.',
      'Для іноземців з-поза ЄС перевірте вимоги до дозволу на роботу (ÚPSVaR).',
      'Надішліть і збережіть підтвердження.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
    onSite: ['Дозвіл на роботу / віза.', 'Договір, розрахункові листи, облік робочого часу – словацькою (на вимогу).'],
    thirdCountry: THIRD,
  },
  {
    code: 'BE',
    name: 'Бельгія',
    declaration: 'Декларація Limosa (L1)',
    authority: 'Бельгійська служба соціального забезпечення (ONSS/RSZ)',
    url: 'https://www.limosa.be',
    when: 'до початку роботи в Бельгії',
    required: true,
    steps: [
      'На limosa.be оберіть декларацію для направленого працівника.',
      'Внесіть дані фірми, працівника, період, адресу місця роботи, бельгійського замовника.',
      'Надішліть – система одразу видає підтвердження L1. Номер внесіть сюди.',
      'Для працівників з-поза ЄС перевірте дозвіл на роботу (регіональна служба зайнятості).',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
    onSite: ['Підтвердження Limosa L1.', 'Дозвіл на роботу / віза.', 'Договір, розрахункові листи, облік часу (на вимогу).'],
    thirdCountry: THIRD,
  },
  {
    code: 'NL',
    name: 'Нідерланди',
    declaration: 'Повідомлення в Meldloket (WagwEU) і дозвіл на роботу (TWV)',
    authority: 'Міністерство соціальних справ і зайнятості Нідерландів / UWV',
    url: 'https://meldloket.postedworkers.nl',
    when: 'до початку роботи в Нідерландах',
    required: true,
    steps: [
      'Для роботодавця з-поза ЄС: перевірте на postedworkers.nl, чи потрібне повідомлення в Meldloket, і подайте заяву на дозвіл на роботу (TWV) через UWV.',
      'Внесіть вид роботи, місце, замовника, період і працівників.',
      'Номер підтвердження внесіть сюди.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
    onSite: ['Дозвіл на роботу (TWV) / віза.', 'Договір, розрахункові листи, облік часу (на вимогу).'],
    thirdCountry: THIRD,
  },
  {
    code: 'FR',
    name: 'Франція',
    declaration: 'Декларація SIPSI (déclaration préalable de détachement)',
    authority: 'Інспекція праці Франції (Ministère du Travail)',
    url: 'https://www.sipsi.travail.gouv.fr',
    when: 'до початку направлення, французькою',
    required: true,
    steps: [
      'Створіть обліковий запис фірми на sipsi.travail.gouv.fr.',
      'Призначте представника у Франції (représentant).',
      'Внесіть дані фірми, замовника, місця роботи, період і працівників.',
      'Для працівників з-поза ЄС потрібен дозвіл на роботу у Франції – перевірте до виїзду.',
      'Надішліть і збережіть підтвердження – номер внесіть сюди.',
    ],
    fields: ['employer', 'person', 'birth', 'citizenship', 'idDoc', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
    onSite: ['Підтвердження SIPSI.', 'Дозвіл на роботу / віза.', 'У представника: договір, розрахункові листи, облік часу – французькою.'],
    extras: [{ sector: 'construction', text: 'Будівництво: картка BTP для кожного працівника (www.cartebtp.fr).' }],
    thirdCountry: THIRD,
  },
]

/** Інша країна ЄС/ЄЕЗ: офіційні сайти про направлення – на Your Europe. */
const OTHER: HostRule = {
  code: 'XX',
  name: 'Інша країна ЄС/ЄЕЗ',
  declaration: 'Повідомлення про направлення в країні призначення',
  authority: 'Установа країни призначення (офіційний сайт про направлення)',
  url: 'https://europa.eu/youreurope/business/human-resources/posting-workers/index_en.htm',
  when: 'зазвичай до початку роботи',
  required: true,
  steps: [
    'На сайті Your Europe оберіть країну – там є офіційний сайт про направлення працівників.',
    'Перевірте вимоги для роботодавця з-поза ЄС: дозвіл на роботу, віза, повідомлення, контактна особа.',
    'Подайте документи й внесіть сюди номер підтвердження.',
  ],
  fields: ['employer', 'person', 'birth', 'citizenship', 'jobTitle', 'dates', 'workAddress', 'client', 'contact'],
  onSite: ['Дозвіл на роботу / віза.', 'Договір, розрахункові листи, облік часу.'],
  thirdCountry: THIRD,
}

export const HOST_RULES: HostRule[] = HOST
export const hostRule = (code: string): HostRule =>
  HOST.find(h => h.code === code) ?? { ...OTHER, code, name: COUNTRY_NAMES[code] ?? OTHER.name }

export function declarationRequired(rule: HostRule, sector: string | null | undefined) {
  if (Array.isArray(rule.required)) return !!sector && rule.required.includes(sector as PostingSector)
  return rule.required
}

/** Поля «A1» у версії UA – довідка про соцстрахування за двосторонньою угодою (якщо є). */
export const A1_APPLIES = true

export const COUNTRY_NAMES: Record<string, string> = {
  AT: 'Австрія',
  BE: 'Бельгія',
  BG: 'Болгарія',
  HR: 'Хорватія',
  CY: 'Кіпр',
  CZ: 'Чехія',
  DK: 'Данія',
  EE: 'Естонія',
  FI: 'Фінляндія',
  FR: 'Франція',
  GR: 'Греція',
  ES: 'Іспанія',
  IE: 'Ірландія',
  LT: 'Литва',
  LU: 'Люксембург',
  LV: 'Латвія',
  MT: 'Мальта',
  NL: 'Нідерланди',
  DE: 'Німеччина',
  PL: 'Польща',
  PT: 'Португалія',
  RO: 'Румунія',
  SK: 'Словаччина',
  SI: 'Словенія',
  SE: 'Швеція',
  HU: 'Угорщина',
  IT: 'Італія',
  NO: 'Норвегія',
  IS: 'Ісландія',
  LI: 'Ліхтенштейн',
  CH: 'Швейцарія',
}

export const CITIZENSHIP_NAMES: Record<string, string> = {
  UA: 'Україна',
  MD: 'Молдова',
  GE: 'Грузія',
  AM: 'Вірменія',
  AZ: 'Азербайджан',
  KZ: 'Казахстан',
  UZ: 'Узбекистан',
  TR: 'Туреччина',
}

export const COUNTRY_OPTIONS = [
  ...HOST.map(h => h.code),
  ...Object.keys(COUNTRY_NAMES)
    .filter(c => c !== HOME.country && !HOST.some(h => h.code === c))
    .sort((a, b) => COUNTRY_NAMES[a].localeCompare(COUNTRY_NAMES[b], 'uk')),
]

export const SECTOR_LABELS: Record<PostingSector, string> = {
  construction: 'Будівництво і монтаж',
  cleaning: 'Прибирання будівель',
  transport: 'Транспорт, експедиція, логістика',
  industry: 'Промисловість, виробництво',
  agriculture: 'Сільське і лісове господарство',
  hospitality: 'Ресторани й готелі',
  care: 'Догляд',
  other: 'Інша галузь',
}

export const KIND_LABELS: Record<PostingKind, string> = {
  posting: 'Направлення в одну країну',
  multi_state: 'Постійна робота в кількох країнах',
}

export const A1_LABELS: Record<A1Status, string> = {
  todo: 'Потрібно подати',
  applied: 'Заяву подано',
  issued: 'Довідку видано',
  refused: 'Відмова',
  not_needed: 'Не стосується',
}

export const DECL_LABELS: Record<DeclarationStatus, string> = {
  todo: 'Потрібно повідомити',
  submitted: 'Повідомлено',
  not_needed: 'Не стосується',
}

export const ALERT_TEXT: Record<PostingAlert, string> = {
  a1_missing: 'Немає довідки про соцстрахування перед виїздом',
  a1_expired: 'Довідка про соцстрахування закінчилась',
  a1_expiring: 'Довідка закінчується раніше за направлення',
  a1_short: 'Довідка коротша за направлення',
  declaration_missing: 'Немає повідомлення/дозволу в країні призначення',
  over_24m: 'Понад 24 місяці – перевірте строк за угодою',
  third_country_worker: 'Працівник з-поза ЄС – потрібен дозвіл на роботу в країні призначення',
}

export const FIELD_LABELS: Record<FieldKey, string> = {
  employer: 'Роботодавець (фірма, що направляє)',
  person: 'Працівник',
  birth: 'Дата і місце народження',
  citizenship: 'Громадянство',
  idDoc: 'Документ, що посвідчує особу',
  address: 'Адреса проживання',
  jobTitle: 'Посада / вид роботи',
  dates: 'Період направлення',
  workAddress: 'Адреса місця роботи за кордоном',
  client: 'Замовник (приймаюча фірма)',
  contact: 'Контактна особа в країні призначення',
  docsPlace: 'Де зберігаються документи в країні призначення',
  sector: 'Галузь',
  a1: 'Довідка про соцстрахування',
}

/** Тексти екрана Кадри → Направлення за кордон. */
export const UI = {
  title: 'Направлення працівників за кордон',
  help: 'Реєстр виїздів працівників на роботу в країни ЄС: довідка про соцстрахування за двосторонньою угодою (якщо є), повідомлення та дозволи в країні призначення. Довідки A1 для роботодавця з України немає – вона лише для фірм з ЄС. MiSK готує дані та інструкцію; документи ви подаєте самі на порталі установи.',
  limosaNote:
    '«Limosa» – це повідомлення лише для Бельгії. Для Німеччини – Meldeportal-Mindestlohn, для Австрії – форма ZKO3, для Польщі – дозвіл типу E. Оберіть країну, і MiSK покаже потрібне.',
  add: 'Нове направлення',
  edit: 'Зміна направлення',
  empty: 'Направлень немає. Додайте перше – MiSK нагадає про документи перед виїздом.',
  worker: 'Працівник',
  otherPerson: 'Інша особа (впишіть нижче)',
  personName: "Ім'я та прізвище",
  country: 'Країна призначення',
  kind: 'Вид виїзду',
  sector: 'Галузь',
  start: 'З',
  end: 'По',
  jobTitle: 'Посада / вид роботи',
  workDescription: 'Опис послуги (що робитиме працівник)',
  clientName: 'Замовник за кордоном (назва)',
  clientAddress: 'Адреса замовника',
  clientTaxId: 'Податковий / реєстраційний номер замовника',
  workAddress: "Адреса місця роботи (об'єкта)",
  contactName: 'Контактна особа в країні призначення',
  contactAddress: 'Адреса контактної особи',
  contactPhone: 'Телефон контактної особи',
  docsPlace: 'Де будуть документи (адреса в країні призначення)',
  a1Section: 'Довідка про соцстрахування (за двосторонньою угодою)',
  a1Status: 'Статус довідки',
  a1AppliedAt: 'Заяву подано',
  a1Number: 'Номер довідки',
  a1From: 'Діє з',
  a1Until: 'Діє до',
  declSection: 'Повідомлення / дозвіл у країні призначення',
  declStatus: 'Статус',
  declRef: 'Номер підтвердження / дозволу',
  declAt: 'Подано',
  notes: 'Нотатки',
  save: 'Зберегти',
  cancel: 'Скасувати',
  saved: 'Направлення збережено',
  deleted: 'Направлення видалено',
  confirmDelete: 'Видалити направлення з реєстру?',
  package: 'Пакет документів',
  closePackage: 'Закрити пакет',
  colPerson: 'Працівник',
  colCountry: 'Країна',
  colDates: 'Період',
  colA1: 'Довідка',
  colDecl: 'Повідомлення',
  colAlerts: 'Увага',
  phase: { planned: 'Заплановано', active: 'Триває', ended: 'Завершено' },
  filterAll: 'Усі',
  filterOpen: 'Поточні й заплановані',
  filterProblems: 'Потребують уваги',
  missingTable: 'У базі немає таблиці направлень – міграція 274-vidriadzhennia-za-kordon.sql запуститься після злиття змін.',
  errors: {
    person: 'Вкажіть працівника',
    country: 'Оберіть країну призначення',
    dates: 'Вкажіть дати: «По» не може бути раніше за «З»',
    notFound: 'Направлення не знайдено',
  },
  docTitle: 'Направлення працівника за кордон – пакет документів',
  docSubtitle: (name: string, country: string) => `${name} → ${country}`,
  docDisclaimer:
    'Зведення даних з MiSK для заповнення заяв на порталах установ. Це не офіційний бланк. Перед поданням перевірте актуальні вимоги на сайті установи.',
  a1DataTitle: (form: string) => `Дані для довідки про соцстрахування (${form})`,
  a1StepsTitle: 'Як отримати довідку',
  a1ConditionsTitle: 'Важливо',
  declDataTitle: (name: string) => `Дані для: ${name}`,
  declStepsTitle: 'Крок за кроком',
  onSiteTitle: 'Документи, які мають бути на місці роботи',
  extrasTitle: 'Додатково в цій галузі',
  thirdCountryTitle: 'Роботодавець і працівники з-поза ЄС',
  employerRows: { name: 'Назва', nip: 'Код ЄДРПОУ / РНОКПП', regon: 'Реєстраційний номер', address: 'Адреса', contact: 'Контакт' },
  personRows: {
    name: "Прізвище та ім'я",
    pesel: 'РНОКПП',
    birth: 'Дата і місце народження',
    citizenship: 'Громадянство',
    idDoc: 'Документ, що посвідчує особу',
    address: 'Адреса проживання',
    contract: 'Договір у фірмі',
  },
  postingRows: {
    country: 'Країна',
    period: 'Період',
    kind: 'Підстава',
    job: 'Посада / вид роботи',
    description: 'Опис послуги',
    client: 'Замовник',
    workAddress: 'Адреса місця роботи',
    contact: 'Контактна особа',
    docsPlace: 'Місце документів',
    a1: 'Довідка',
    sector: 'Галузь',
  },
  missing: '— заповніть —',
  idDocTypes: { '1': 'Паспорт (ID-картка)', '2': 'Закордонний паспорт' } as Record<string, string>,
  since: 'з',
  declOptional:
    'У цій галузі повідомлення зазвичай не обов\'язкове – перевірте перелік галузей на порталі й позначте «Не стосується» або «Повідомлено».',
  portal: 'Портал',
  authority: 'Установа',
  deadline: 'Строк',
  openPortal: 'Відкрити портал',
  fromHr: 'Дані працівника з Кадрів (Табелі → Працівники). Відсутні дані доповніть у картці працівника.',
  tripsLink: 'Добові та витрати поїздки: Кадри → Відрядження',
}

const fmtDate = (d: string) => d.split('-').reverse().join('.')

/** Нагадування (дзвіночок + e-mail особам з доступом до Кадрів). */
export const REMINDER = {
  a1Expiring: (p: { person: string; country: string; until: string; end: string }, tier: ReminderTier) => ({
    title: `Довідка про соцстрахування закінчується ${tier === 'week' ? 'за тиждень' : tier === 'two_weeks' ? 'за 2 тижні' : 'за місяць'}: ${p.person}`,
    body: `Довідка для ${p.person} (${p.country}) діє до ${fmtDate(p.until)}, а направлення триває до ${fmtDate(p.end)}. Подайте заяву на нову довідку або скоротіть виїзд.`,
  }),
  beforeStart: (p: { person: string; country: string; start: string; a1: boolean; declaration: string | null }) => ({
    title: `Виїзд ${p.person} (${p.country}) ${fmtDate(p.start)} – бракує документів`,
    body: [
      `${p.person} починає роботу в країні: ${p.country} ${fmtDate(p.start)}.`,
      p.a1 ? 'Немає довідки про соцстрахування – подайте заяву або позначте «Не стосується», якщо угоди з країною немає.' : '',
      p.declaration ? `Немає: ${p.declaration} – потрібно подати до початку роботи.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  }),
  button: 'Відкрити направлення',
}
