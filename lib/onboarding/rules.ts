import { isModuleKey, moduleLabel, type ModuleKey } from '@/lib/modules'
import type { NavShortcut } from '@/lib/nav-shortcuts-core'
import { proposeUpcoming, type UpcomingProposal } from './upcoming'

/**
 * Onboarding nowych klientów (MISK-005): branże, moduły proponowane dla branży i reguły zapasowe
 * (gdy AI nie odpowie). Opis działalności ma pierwszeństwo przed kodem PKD: sygnały z opisu
 * dokładają i zmieniają branżę, PKD jest tylko punktem wyjścia.
 */

export const INDUSTRIES = {
  budownictwo: 'Будівництво та ремонт',
  handel: 'Торгівля',
  transport: 'Транспорт і логістика',
  it: 'IT та цифрові послуги',
  gastronomia: 'Ресторани та готелі',
  produkcja: 'Виробництво',
  motoryzacja: 'Авто (СТО, шиномонтаж, детейлінг)',
  uroda: 'Краса, здоров’я та спорт',
  uslugi: 'Послуги',
} as const

export type IndustryKey = keyof typeof INDUSTRIES

export function isIndustry(v: unknown): v is IndustryKey {
  return typeof v === 'string' && v in INDUSTRIES
}

/**
 * Moduły, które onboarding włącza albo wyłącza. Pozostałe (MiSKa, WhatsApp, Zestawienia, Polisy,
 * dopisek na dokumentach) zostają bez zmian. 'marketplace' (Allegro i inne platformy) i 'kurierzy'
 * (przesyłki) działają, gdy moduł jest w MODULES – do tego czasu są pomijane.
 */
export const ONBOARDING_MODULES = [
  'projects',
  'site_workers',
  'retention',
  'site_protocols',
  'offers',
  'wz',
  'wz_received',
  'warehouse',
  'product_cards',
  'purchase_orders',
  'nonconformities',
  'tire_storage',
  'vehicle_history',
  'service_orders',
  'passes',
  'work_agency',
  'recipes',
  'rentals',
  'equipment_rental',
  'fuel_cards',
  'job_time',
  'complaints',
  'bookings',
  'cash_register',
  'recurring',
  'hr',
  'legalization',
  'vehicles',
  'leases',
  'contracts',
  'insurance',
  'reports',
  'whatsapp',
] as const

/** Moduły przydatne prawie każdej firmie: włączone, chyba że opis albo AI mówi inaczej. */
const DEFAULT_ON = new Set(['reports', 'insurance', 'whatsapp', 'contracts'])

/** Klucze z listy onboardingu, które istnieją w tej wersji programu. */
export function onboardingModuleKeys(): ModuleKey[] {
  return (ONBOARDING_MODULES as readonly string[]).filter(isModuleKey) as ModuleKey[]
}

export const INDUSTRY_MODULES: Record<IndustryKey, string[]> = {
  budownictwo: [
    'projects',
    'site_workers',
    'wz',
    'wz_received',
    'offers',
    'retention',
    'site_protocols',
    'hr',
    'vehicles',
  ],
  handel: ['warehouse', 'wz', 'wz_received', 'offers'],
  transport: ['vehicles', 'hr', 'recurring', 'leases'],
  it: ['projects', 'recurring', 'offers'],
  gastronomia: ['warehouse', 'hr', 'cash_register'],
  produkcja: [
    'warehouse',
    'wz',
    'wz_received',
    'offers',
    'hr',
    'projects',
    'product_cards',
    'purchase_orders',
    'nonconformities',
  ],
  motoryzacja: [
    'service_orders',
    'tire_storage',
    'vehicle_history',
    'bookings',
    'warehouse',
    'offers',
    'cash_register',
    'hr',
  ],
  uroda: ['bookings', 'cash_register', 'recurring'],
  uslugi: ['offers', 'recurring'],
}

/** Funkcje programu (nie moduły do wyłączania), które warto pokazać danej branży. */
export interface Feature {
  id: string
  label: string
  href: string
}
export const FEATURES: Record<string, Feature> = {
  budzet: { id: 'budzet', label: 'Бюджет проєкту (план і факт)', href: '/invoices/projects' },
  rentownosc: { id: 'rentownosc', label: 'Прибутковість проєктів (Звіти)', href: '/client/reports' },
  leasing: { id: 'leasing', label: 'Лізинги', href: '/client/leases' },
  dostawcy: { id: 'dostawcy', label: 'Контрагенти і постачальники', href: '/invoices/contractors' },
  waluty: { id: 'waluty', label: 'Рахунки у валюті та двомовні', href: '/invoices/new' },
  cennik: { id: 'cennik', label: 'Прайс-лист послуг і товарів', href: '/invoices/price-list' },
  zakupy: { id: 'zakupy', label: 'Вхідні рахунки та витрати', href: '/invoices/cost' },
}
const INDUSTRY_FEATURES: Record<IndustryKey, string[]> = {
  budownictwo: ['budzet', 'rentownosc', 'cennik'],
  handel: ['dostawcy', 'cennik'],
  transport: ['leasing', 'zakupy'],
  it: ['waluty', 'rentownosc'],
  gastronomia: ['dostawcy', 'zakupy'],
  produkcja: ['dostawcy', 'cennik'],
  motoryzacja: ['cennik', 'dostawcy'],
  uroda: ['cennik', 'zakupy'],
  uslugi: ['cennik'],
}

/** Skróty w górnym pasku (4 miejsca „+”) proponowane dla branży – „układ panelu”. */
const INDUSTRY_SHORTCUTS: Record<IndustryKey, { href: string; title: string }[]> = {
  budownictwo: [
    { href: '/invoices/projects', title: 'Проєкти' },
    { href: '/invoices/offers', title: 'Пропозиції' },
    { href: '/invoices/protokoly-robot', title: 'Акти приймання' },
    { href: '/client/reports', title: 'Звіти' },
  ],
  handel: [
    { href: '/invoices/warehouse', title: 'Склад' },
    { href: '/invoices/wz', title: 'Накладні' },
    { href: '/invoices/sales', title: 'Продажі' },
    { href: '/invoices/cost', title: 'Закупівлі' },
  ],
  transport: [
    { href: '/client/vehicles', title: 'Транспорт' },
    { href: '/client/leases', title: 'Лізинги' },
    { href: '/invoices/cost', title: 'Закупівлі' },
    { href: '/invoices/sales', title: 'Продажі' },
  ],
  it: [
    { href: '/invoices/projects', title: 'Проєкти' },
    { href: '/invoices/recurring', title: 'Регулярні рахунки' },
    { href: '/invoices/sales', title: 'Продажі' },
    { href: '/invoices/cost', title: 'Закупівлі' },
  ],
  gastronomia: [
    { href: '/invoices/cost', title: 'Закупівлі' },
    { href: '/invoices/warehouse', title: 'Склад' },
    { href: '/hr', title: 'Кадри' },
    { href: '/invoices/sales', title: 'Продажі' },
  ],
  produkcja: [
    { href: '/invoices/warehouse', title: 'Склад' },
    { href: '/invoices/wz', title: 'Накладні' },
    { href: '/invoices/offers', title: 'Пропозиції' },
    { href: '/invoices/sales', title: 'Продажі' },
  ],
  motoryzacja: [
    { href: '/invoices/sales', title: 'Продажі' },
    { href: '/invoices/warehouse', title: 'Склад' },
    { href: '/invoices/cost', title: 'Закупівлі' },
    { href: '/invoices/offers', title: 'Пропозиції' },
  ],
  uroda: [
    { href: '/invoices/sales', title: 'Продажі' },
    { href: '/invoices/cost', title: 'Закупівлі' },
    { href: '/invoices/price-list', title: 'Прайс-лист' },
    { href: '/client/reports', title: 'Звіти' },
  ],
  uslugi: [
    { href: '/invoices/sales', title: 'Продажі' },
    { href: '/invoices/cost', title: 'Закупівлі' },
    { href: '/invoices/offers', title: 'Пропозиції' },
    { href: '/client/reports', title: 'Звіти' },
  ],
}

/** Branża z kodu КВЕД: dział, a dla urody także klasa. */
export function industryFromPkd(code: string | null | undefined): IndustryKey | null {
  const d = Number(
    String(code ?? '')
      .replace(/\D/g, '')
      .slice(0, 2),
  )
  if (!d) return null
  // КВЕД-2010: автомобілі = розділ 45, краса = 96.02, 96.04, 93.13 і розділ 86
  const d4 = String(code ?? '')
    .replace(/\D/g, '')
    .slice(0, 4)
  if (d >= 41 && d <= 43) return 'budownictwo'
  if (d === 45) return 'motoryzacja'
  if (/^(9602|9604|9313)/.test(d4) || d === 86) return 'uroda'
  if (d >= 46 && d <= 47) return 'handel'
  if (d >= 49 && d <= 53) return 'transport'
  if (d === 62 || d === 63 || d === 58) return 'it'
  if (d === 55 || d === 56) return 'gastronomia'
  if (d >= 10 && d <= 33) return 'produkcja'
  return 'uslugi'
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

/** Branża z opisu słowami (ważniejsza niż PKD). */
const INDUSTRY_WORDS: [IndustryKey, RegExp][] = [
  // Без \b: межа слова в JS не працює з кирилицею; „й” і „ї” після norm() стають „и” та „і”
  [
    'motoryzacja',
    /(шиномонтаж|шин[иа]|вулканіз|сто(?![а-яіїєґ])|автосервіс|автомеханік|детеилінг|автомиик|миика авто|фарбування авто|рихтуван)/,
  ],
  ['uroda', /(перукар|барбер|косметол|салон краси|манікюр|нігт|фізіотерап|масаж|спортзал|фітнес|стоматолог)/],
  [
    'budownictwo',
    /(будинк|утеплен|покрівельн|бруківк|тротуарн[аі] плитк|сонячн[іa-я]* (панел|станц|електростанц)|теплов\S* насос|коробк[аиу] будинк|генпідряд|генеральн\S* підрядник|земляні робот|земляних робіт|котлован|каналізац|паркан|монтаж вікон|металопластик|будів|будуєм|ремонт квартир|ремонт будин|оздоблюв|фасад|покрівл|штукатур|плитк|сантехн|електромонтаж|мулярн|гіпсокартон|стел[іь]|підлог|девелоп)/,
  ],
  ['transport', /(перевез|вантажоперевез|транспорт|експедиц|фур[аи]|вантажів|автопарк|логіст|кур['’]?єр|переізд)/],
  ['gastronomia', /(ресторан|кафе|кав['’]?ярн|бар(?![а-яіїєґ])|піцер|кейтерин|кухн|готел|хостел|садиб)/],
  ['it', /(програмн|програміст|розробк|застосунк|software|saas|сайт|it\b|айті|хостинг|впроваджен)/],
  ['handel', /(магазин|продаю товар|продаємо товар|торгівл|оптов|інтернет-магазин|e-?commerce|prom\.ua|rozetka|товар)/],
  ['produkcja', /(виробля|виробництв|виготовля|цех|швейн|столяр)/],
]

/** Sygnały z opisu → moduły do włączenia. */
const MODULE_WORDS: [string, RegExp][] = [
  ['hr', /(працівник|працівни|наймані|штат|бригад|договір підряду|цпх)/],
  ['vehicles', /(автомобіл|машин[аиу]|авто(?![а-яіїєґ])|бус(?![а-яіїєґ])|вантажів|автопарк|пальн|лізинг)/],
  ['warehouse', /(склад|залишк|товар)/],
  ['recurring', /(абонемент|підписк|щомісяц|щомісячн|фіксован[аі] оплат)/],
  ['cash_register', /(прро|касов|чек[иі]?(?![а-яіїєґ])|роздрібн)/],
  ['projects', /(проєкт|проект|замовлен|об['’]?єкт)/],
  ['site_workers', /(субпідрядн|на об['’]?єкт|бригад)/],
  ['retention', /(гарантійн[аі] утриман|забезпеченн|інвестор|генпідряд|генеральн\S* підрядник|девелоп)/],
  ['offers', /(комерційн[аі] пропозиц|пропозиц|кошторис|прорахун)/],
  ['wz_received', /(накладн[іа]? від постачальн|прихідн[аі] накладн|прийом товар|отриман[іа] накладн)/],
  ['wz', /(видатков[аі] накладн|накладн|відвантаж)/],
  ['site_protocols', /(акт приймання|акт виконаних робіт)/],
  [
    'tire_storage',
    /(шиномонтаж|шин(?![а-яіїєґ])|шини|шинн|вулканіз|перевзуван|детеилінг|сто(?![а-яіїєґ])|автосервіс|механік)/,
  ],
  // „й” і „ї” після norm() – це „и” та „і”
  [
    'service_orders',
    /(сто(?![а-яіїєґ])|автосервіс|маистерн|механік|сервісн|ремонт технік|ремонт авто|ремонт телефон|несправн|діагностик)/,
  ],
  ['complaints', /(рекламац|гаранті[иія]н\S* (ремонт|обслугов)|повернення товар|скарг)/],
  [
    'job_time',
    /(облік часу|робочии час|погодинн|годин\S* на (замовлен|об['’]?єкт|проєкт)|software|програміст|агентств|архітект|адвокат)/,
  ],
  ['fuel_cards', /(паливн[аіу]\S* карт|заправк|перевезен|експедиц|автопарк)/],
  ['equipment_rental', /(прокат|оренда технік|оренда обладнан|риштуван)/],
  ['rentals', /(здаю|здаємо|орендар|комунальн|оренда приміщ|в оренду)/],
  ['recipes', /(рецепт|техкарт|food cost|інгредієнт|порці|страв|ресторан|кафе|кав['’]?ярн|пекарн|кондитер)/],
  ['work_agency', /(агентств\S* (праці|з праце|заинят|персонал)|тимчасов\S* працівник|лізинг персонал|аутстаф)/],
  ['passes', /(абонемент|пакет\S* (послуг|процедур|занят)|спортзал|фітнес|школ\S* (танц|мов)|иога|басеин)/],
  [
    'vehicle_history',
    /(детеилінг|автомиик|миика авто|миємо авто|обклеюван|плівк\S* ppf|ppf|кераміч\S* покрит|полірув\S* (авто|кузов|лак)|антикор|шумоізоляц|хімчистк\S* салон)/,
  ],
  ['bookings', /(запис|бронюван|візит|графік|перукар|барбер|косметол|салон|автомиик|миика|детеилінг)/],
  ['leases', /(лізинг(?! персонал)|leasing)/],
  ['contracts', /(договір з клієнт|договори з клієнт|договір з постачальн|контракт)/],
  ['insurance', /(страхов|поліс)/],
]

/** Potrzeby, których program jeszcze nie obsługuje – dla administracji (lista życzeń). */
const MISSING_WORDS: [string, RegExp][] = [
  ['Кур’єри (Нова пошта, Укрпошта)', /(нова пошта|новою поштою|укрпошт|meest|посилк|відправк)/],
  ['Продажі на маркетплейсах (Prom, Rozetka)', /(prom|rozetka|розетк|маркетплейс|olx)/],
]

/** Firma jednoosobowa: bez ludzi nie potrzeba Kadr, pracowników na budowach, przetargów ani kaucji (chyba że opis o nich mówi). */
const SOLO_WORDS =
  /(працюю сам|працюю сама|роблю сам|роблю сама|роблю все сам|я сам(?![а-яіїєґ])|я сама(?![а-яіїєґ])|без працівник|без найманих|не маю працівник|не наимаю|одноосіб)/g
const SOLO_OFF: Record<string, string> = {
  hr: 'Ви працюєте самі – увімкніть, коли наймете людей або залучите субпідрядників.',
  site_workers: 'Ви працюєте самі – увімкніть, коли наймете людей або залучите субпідрядників.',
  retention: 'Увімкніть, коли замовник почне утримувати гарантійну суму з ваших рахунків.',
}

/** Czy opis mówi o firmie jednoosobowej (i nie wspomina jednocześnie o pracownikach). */
export function isSoloCompany(description: string): boolean {
  const text = norm(description)
  if (!new RegExp(SOLO_WORDS.source).test(text)) return false
  const rest = text.replace(SOLO_WORDS, ' ')
  return !MODULE_WORDS.some(([k, re]) => (k === 'hr' || k === 'site_workers') && re.test(rest))
}

/** Moduły „wkrótce”, które już działają w ramach włączonego modułu (wkrótce → moduł): nie podpowiadamy ich. */
const UPCOMING_COVERED_BY: Record<string, string> = {}
export function withoutCovered(upcoming: UpcomingProposal[], modules: ModuleProposal[]): UpcomingProposal[] {
  const on = new Set(modules.filter(m => m.on).map(m => m.key))
  return upcoming.filter(u => !(UPCOMING_COVERED_BY[u.key] && on.has(UPCOMING_COVERED_BY[u.key])))
}

export interface ModuleProposal {
  key: string
  on: boolean
  reason: string
}

export interface OnboardingAnalysis {
  industry: IndustryKey
  industryLabel: string
  summary: string
  customers: string | null
  employees: string | null
  salesChannels: string | null
  /** Czynności firmy krok po kroku (z wywiadu). */
  activities?: string[]
  needs: string[]
  problems: string[]
  missing: string[]
  /** Wnioski do profilu księgowego (lista dokumentów w miesiącu). */
  hasCar: boolean
  hasLeasing: boolean
  foreignSubscriptions: boolean
  businessType: 'services' | 'trade' | 'mixed' | 'other'
  source: 'ai' | 'rules'
}

export interface Proposal {
  analysis: OnboardingAnalysis
  modules: ModuleProposal[]
  /** Moduły „wkrótce” pasujące do firmy (lib/onboarding/upcoming.ts). */
  upcoming?: UpcomingProposal[]
  features: Feature[]
  shortcuts: NavShortcut[]
}

/**
 * Moduły dla branży i sygnałów z opisu: każdy moduł onboardingu dostaje on/off i powód.
 * `pkdIndustry` – branża z głównego kodu działalności: dla budownictwa (41–43) moduły budowlane zostają,
 * nawet gdy opis wskazuje inną branżę (np. budowlanka z transportem albo sklepem) – opis tylko dokłada.
 */
export function proposeModules(
  industry: IndustryKey,
  description: string,
  aiOn: Record<string, string> = {},
  pkdIndustry: IndustryKey | null = null,
): ModuleProposal[] {
  const solo = isSoloCompany(description)
  const text = norm(description).replace(SOLO_WORDS, ' ')
  const base = new Set(INDUSTRY_MODULES[industry])
  if (pkdIndustry === 'budownictwo') for (const k of INDUSTRY_MODULES.budownictwo) base.add(k)
  return onboardingModuleKeys().map(key => {
    if (aiOn[key]) return { key, on: true, reason: aiOn[key] }
    const word = MODULE_WORDS.find(([k, re]) => k === key && re.test(text))
    if (word) return { key, on: true, reason: 'Випливає з вашого опису діяльності.' }
    if (solo && SOLO_OFF[key]) return { key, on: false, reason: SOLO_OFF[key] }
    // legalizacja i podwykonawcy tylko, gdy opis o nich mówi (nie każda firma budowlana ich ma)
    if (key === 'legalization') return { key, on: false, reason: 'Увімкніть, коли наймете іноземців.' }
    if (base.has(key)) return { key, on: true, reason: `Типово для галузі: ${INDUSTRIES[industry]}.` }
    if (DEFAULT_ON.has(key))
      return { key, on: true, reason: 'Корисно більшості компаній. Якщо не користуєтеся, можна вимкнути.' }
    return { key, on: false, reason: 'Поки не потрібно. Увімкнути можна будь-коли.' }
  })
}

export function industryFeatures(industry: IndustryKey): Feature[] {
  return INDUSTRY_FEATURES[industry].map(id => FEATURES[id]).filter(Boolean)
}

/** Skróty branży, bez tych, których moduł będzie wyłączony. */
export function industryShortcuts(industry: IndustryKey, modules: ModuleProposal[]): NavShortcut[] {
  const off = new Set(modules.filter(m => !m.on).map(m => m.key))
  const hrefModule: Record<string, string> = {
    '/invoices/projects': 'projects',
    '/invoices/wz': 'wz',
    '/invoices/wz-od-dostawcow': 'wz_received',
    '/invoices/offers': 'offers',
    '/invoices/warehouse': 'warehouse',
    '/invoices/recurring': 'recurring',
    '/client/vehicles': 'vehicles',
    '/hr': 'hr',
    '/invoices/protokoly-robot': 'site_protocols',
  }
  const list = INDUSTRY_SHORTCUTS[industry].filter(s => !off.has(hrefModule[s.href] ?? ''))
  for (const extra of [
    { href: '/invoices/sales', title: 'Продажі' },
    { href: '/invoices/cost', title: 'Закупівлі' },
    { href: '/client/reports', title: 'Звіти' },
  ]) {
    if (list.length >= 4) break
    if (!list.some(s => s.href === extra.href)) list.push(extra)
  }
  return list.slice(0, 4)
}

/** Branża: opis słowami wygrywa z PKD; bez sygnałów w opisie – główny PKD, potem pozostałe. */
export function detectIndustry(description: string, pkdMain: string | null, pkdCodes: string[] = []): IndustryKey {
  const text = norm(description)
  let best: { key: IndustryKey; hits: number } | null = null
  for (const [key, re] of INDUSTRY_WORDS) {
    const hits = (text.match(new RegExp(re.source, 'g')) ?? []).length
    if (hits && (!best || hits > best.hits)) best = { key, hits }
  }
  // Opis i kod działalności zgodne (np. „budujemy domy, mamy flotę busów” przy 41.20): wygrywa branża z kodu
  const fromCode = industryFromPkd(pkdMain)
  if (best && fromCode && fromCode !== best.key) {
    const re = INDUSTRY_WORDS.find(([k]) => k === fromCode)?.[1]
    if (re && re.test(text)) return fromCode
  }
  if (best) return best.key
  return fromCode ?? pkdCodes.map(industryFromPkd).find(Boolean) ?? 'uslugi'
}

/** Analiza bez AI (zapas, gdy model nie odpowie): branża, moduły, skróty, wnioski do profilu księgowego. */
export function ruleProposal(description: string, pkdMain: string | null, pkdCodes: string[] = []): Proposal {
  const industry = detectIndustry(description, pkdMain, pkdCodes)
  const text = norm(description)
  const modules = proposeModules(industry, description, {}, industryFromPkd(pkdMain))
  return {
    analysis: {
      industry,
      industryLabel: INDUSTRIES[industry],
      summary: description.trim().slice(0, 600),
      customers: null,
      employees: null,
      salesChannels: null,
      activities: [],
      needs: [],
      problems: [],
      missing: MISSING_WORDS.filter(([, re]) => re.test(text)).map(([l]) => l),
      hasCar: /(автомобіл|машин[аиу]|авто(?![а-яіїєґ])|бус(?![а-яіїєґ])|вантажів|автопарк)/.test(text),
      hasLeasing: /(лізинг|leasing)/.test(text),
      foreignSubscriptions: /(закордон|іноземн|підписк|google|microsoft|adobe|aws)/.test(text),
      businessType:
        industry === 'handel'
          ? 'trade'
          : industry === 'produkcja' || industry === 'gastronomia' || industry === 'motoryzacja'
            ? 'mixed'
            : 'services',
      source: 'rules',
    },
    modules,
    upcoming: withoutCovered(proposeUpcoming(description, [pkdMain ?? '', ...pkdCodes].filter(Boolean)), modules),
    features: industryFeatures(industry),
    shortcuts: industryShortcuts(industry, modules),
  }
}

/** Lista wyłączonych modułów po zastosowaniu wyboru (moduły spoza onboardingu bez zmian). */
export function applyChoice(currentDisabled: readonly string[], chosen: Record<string, boolean>): string[] {
  const keys = new Set<string>(onboardingModuleKeys())
  const out = new Set<string>(currentDisabled.filter(isModuleKey))
  for (const [k, on] of Object.entries(chosen)) {
    if (!keys.has(k)) continue
    if (on) out.delete(k)
    else out.add(k)
  }
  return [...out]
}

export function proposalLabel(key: string): string {
  return isModuleKey(key) ? moduleLabel(key) : key
}
