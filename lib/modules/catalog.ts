import { MODULE_PARENT, MODULES, moduleFlags, moduleLabel, type ModuleFlags, type ModuleKey } from '@/lib/modules'
import { INDUSTRIES, INDUSTRY_MODULES, type IndustryKey } from '@/lib/onboarding/rules'

/**
 * Katalog modułów (Adaptive Business 360, etap 1): jedno miejsce z opisem KAŻDEGO modułu z `MODULES` –
 * kategoria, rodzaj, ekran wejściowy i słowa, po których MiSKa rozpoznaje polecenie („włącz magazyn”).
 * `Record<ModuleKey, …>` wymusza wpis dla każdego nowego modułu (bez wpisu build się nie skompiluje),
 * więc lista dla Ustawień programu, MiSKi i onboardingu nie rozjedzie się. Plik czysty (bez bazy).
 *
 * Rdzeń księgowy (CORE_AREAS) nie jest modułem: nie da się go wyłączyć, bo dotyczy obowiązków prawnych
 * i integralności danych (faktury, KSeF, VAT/JPK, podatki, ZUS). Działy księgowości dopasowują się same
 * do formy firmy (lib/tax-forms, „Forma opodatkowania i księgowość wg formy firmy”).
 */

export const MODULE_CATEGORIES = {
  sprzedaz: 'Sprzedaż i oferty',
  zakupy: 'Zakupy i dostawy',
  projekty: 'Projekty i budowy',
  magazyn: 'Magazyn i produkcja',
  kadry: 'Kadry',
  majatek: 'Auta, umowy i polisy',
  klienci: 'Obsługa klientów (wizyty, przechowalnia, historia pojazdów, zlecenia serwisowe, reklamacje)',
  komunikacja: 'MiSKa, komunikacja i zestawienia',
} as const
export type ModuleCategory = keyof typeof MODULE_CATEGORIES

/** Krótkie nazwy zakładek nad listą modułów w Ustawieniach programu. */
export const MODULE_TABS: Record<ModuleCategory, string> = {
  sprzedaz: 'Sprzedaż i oferty',
  zakupy: 'Zakupy i dostawy',
  projekty: 'Projekty i budowy',
  magazyn: 'Magazyn i produkcja',
  kadry: 'Kadry',
  majatek: 'Auta, umowy i polisy',
  klienci: 'Obsługa klientów',
  komunikacja: 'MiSKa i zestawienia',
}

/** Rodzaj modułu (klasyfikacja z MISK ADAPTIVE BUSINESS 360, pkt 5) – rdzeń jest osobno w CORE_AREAS. */
export const MODULE_KINDS = {
  optional: 'Opcjonalny',
  industry: 'Branżowy',
  integration: 'Integracja',
  advanced: 'Zaawansowany',
  administrative: 'Administracyjny',
} as const
export type ModuleKind = keyof typeof MODULE_KINDS

export interface ModuleInfo {
  category: ModuleCategory
  kind: ModuleKind
  /** Ekran wejściowy modułu (adres w aplikacji, nie z AI) */
  href: string
  /** Słowa z poleceń użytkownika (małe litery, bez polskich znaków; początek słowa wystarczy) */
  words: readonly string[]
}

export const MODULE_INFO: Record<ModuleKey, ModuleInfo> = {
  recurring: {
    category: 'sprzedaz',
    kind: 'optional',
    href: '/invoices/recurring',
    words: ['cykliczn', 'abonament', 'co miesiac', 'powtarzaln', 'subskrypc'],
  },
  projects: {
    category: 'projekty',
    kind: 'optional',
    href: '/invoices/projects',
    words: ['projekt', 'zakres', 'budzet projekt', 'rentownosc projekt'],
  },
  site_workers: {
    category: 'projekty',
    kind: 'industry',
    href: '/invoices/projects/pracownicy',
    words: ['pracownicy na budow', 'dziennik budowy', 'ekip', 'brygad'],
  },
  retention: {
    category: 'sprzedaz',
    kind: 'industry',
    href: '/invoices',
    words: ['kaucj', 'zatrzyman', 'gwarancyjn'],
  },
  cash_register: {
    category: 'sprzedaz',
    kind: 'optional',
    href: '/invoices',
    words: ['kasa fiskaln', 'kasy fiskaln', 'kase fiskaln', 'raport z kasy', 'paragon'],
  },
  warehouse: {
    category: 'magazyn',
    kind: 'optional',
    href: '/invoices/warehouse',
    words: ['magazyn', 'stany', 'stan towar', 'remanent', 'zapas'],
  },
  site_protocols: {
    category: 'projekty',
    kind: 'industry',
    href: '/invoices/protokoly-robot',
    words: ['protokol', 'odbior robot', 'protokolant'],
  },
  product_cards: {
    category: 'magazyn',
    kind: 'industry',
    href: '/produkcja/karty',
    words: ['karty produkt', 'karta produkt', 'numer seryjn', 'numery seryjn', 'produkcj'],
  },
  purchase_orders: {
    category: 'zakupy',
    kind: 'advanced',
    href: '/produkcja/zamowienia',
    words: ['zamowien', 'zamowienia zakupu', 'zamowienie do dostawc'],
  },
  nonconformities: {
    category: 'magazyn',
    kind: 'industry',
    href: '/produkcja/niezgodnosci',
    words: ['niezgodnos', 'reklamacj'],
  },
  offers: {
    category: 'sprzedaz',
    kind: 'optional',
    href: '/invoices/offers',
    words: ['ofert', 'wycen', 'kosztorys'],
  },
  wz: {
    category: 'sprzedaz',
    kind: 'optional',
    href: '/invoices/wz',
    words: ['wz', 'wydani', 'wydanie towaru'],
  },
  wz_received: {
    category: 'zakupy',
    kind: 'optional',
    href: '/invoices/wz-od-dostawcow',
    words: ['wz od dostawc', 'dowod dostawy', 'dowody dostawy', 'dostaw'],
  },
  tire_storage: {
    category: 'klienci',
    kind: 'industry',
    href: '/przechowalnia',
    words: ['opon', 'przechowalni', 'hotel opon', 'wulkaniz'],
  },
  vehicle_history: {
    category: 'klienci',
    kind: 'industry',
    href: '/historia-pojazdow',
    words: [
      'historia pojazd',
      'historia aut',
      'detailing',
      'myjni',
      'oklejan',
      'konserwacj podwoz',
      'wyglusz',
      'zdjecia przed i po',
    ],
  },
  complaints: {
    category: 'klienci',
    kind: 'industry',
    href: '/reklamacje',
    words: ['reklamacj', 'gwarancj', 'rekojmi', 'zwrot towaru'],
  },
  job_time: {
    category: 'projekty',
    kind: 'industry',
    href: '/czas-zlecen',
    words: ['czas pracy na zlecen', 'godziny na zlecen', 'roboczogodzin', 'rozliczenie godzin'],
  },
  fuel_cards: {
    category: 'majatek',
    kind: 'industry',
    href: '/karty-paliwowe',
    words: ['karty paliwow', 'karta paliwow', 'kart paliwow', 'tankowani'],
  },
  equipment_rental: {
    category: 'klienci',
    kind: 'industry',
    href: '/wypozyczalnia',
    words: ['wypozyczaln', 'wypozyczeni', 'wynajem sprzet', 'wynajem maszyn', 'wypozyczanie sprzet'],
  },
  rentals: {
    category: 'klienci',
    kind: 'industry',
    href: '/najem',
    words: ['najem lokal', 'najemc', 'wynajem lokal', 'wynajem mieszkan', 'rozliczenie mediow', 'rozliczanie mediow'],
  },
  recipes: {
    category: 'magazyn',
    kind: 'industry',
    href: '/receptury',
    words: ['receptur', 'food cost', 'koszt dania', 'koszt porcji'],
  },
  passes: {
    category: 'klienci',
    kind: 'industry',
    href: '/karnety',
    words: ['karnet', 'pakiet zabieg', 'pakiet uslug', 'wejsci'],
  },
  service_orders: {
    category: 'klienci',
    kind: 'industry',
    href: '/zlecenia',
    words: ['zlecenia serwis', 'zlecenie serwis', 'karta napraw', 'warsztat', 'serwis sprzet', 'napraw'],
  },
  bookings: {
    category: 'klienci',
    kind: 'industry',
    href: '/wizyty',
    words: ['wizyt', 'rezerwac', 'termin klient', 'kalendarz wizyt'],
  },
  hr: {
    category: 'kadry',
    kind: 'optional',
    href: '/hr',
    words: ['kadr', 'pracownik', 'pracownicy', 'pracownikami', 'plac', 'wynagrodz', 'umowy o prace', 'zatrudni'],
  },
  work_agency: {
    category: 'kadry',
    kind: 'industry',
    href: '/agencja-pracy',
    words: ['agencja pracy', 'agencj', 'kandydat', 'kraz', 'praca tymczasow', 'pracownik tymczasow', 'rekrutac'],
  },
  legalization: {
    category: 'kadry',
    kind: 'industry',
    href: '/hr/legalizacja',
    words: ['legalizac', 'cudzoziem', 'karta pobytu', 'zezwolenie na prace', '90/180'],
  },
  reports: {
    category: 'komunikacja',
    kind: 'optional',
    href: '/client/reports',
    words: ['zestawien', 'raport', 'oplacalnos', 'koszty ogolne'],
  },
  insurance: {
    category: 'majatek',
    kind: 'optional',
    href: '/client/insurance',
    words: ['polis', 'ubezpiecz'],
  },
  whatsapp: {
    category: 'komunikacja',
    kind: 'integration',
    href: '/whatsapp',
    words: ['whatsapp', 'whatsappa'],
  },
  si_msk: {
    category: 'komunikacja',
    kind: 'optional',
    href: '/si-msk',
    words: ['miska', 'asystent'],
  },
  referral: {
    category: 'komunikacja',
    kind: 'administrative',
    href: '/program-polecajacy',
    words: ['polecaj', 'program polecajacy', 'polecen'],
  },
  vehicles: {
    category: 'majatek',
    kind: 'optional',
    href: '/client/vehicles',
    words: ['pojazd', 'samochod', 'auta', 'flot', 'przeglad'],
  },
  leases: {
    category: 'majatek',
    kind: 'optional',
    href: '/client/leases',
    words: ['leasing'],
  },
  contracts: {
    category: 'majatek',
    kind: 'optional',
    href: '/client/contracts',
    words: ['umowy firmy', 'umowy z klient', 'umowy z dostawc', 'umow'],
  },
  app_footer: {
    category: 'sprzedaz',
    kind: 'administrative',
    href: '/settings/invoices',
    words: ['dopisek', 'stopk', 'informacja o aplikacji', 'wygenerowano'],
  },
}

/** Ustawienia programu z przełącznikami modułów. */
export const MODULES_SETTINGS_HREF = '/settings/program'

/** Rdzeń programu: zawsze włączony (obowiązki prawne, integralność danych). Słowa jak w MODULE_INFO. */
export const CORE_AREAS: readonly { label: string; href: string; words: readonly string[] }[] = [
  { label: 'Faktury sprzedaży', href: '/invoices', words: ['faktur', 'sprzedaz'] },
  { label: 'Faktury zakupu i koszty', href: '/invoices/cost', words: ['koszt', 'zakup'] },
  { label: 'Реєстр ПДВ', href: '/invoices/vat', words: ['vat', 'пдв'] },
  { label: 'Податки та ЄСВ', href: '/client/taxes', words: ['podat', 'zus', 'pit', 'cit', 'подат', 'єсв'] },
  { label: 'Dokumenty', href: '/documents', words: ['dokument'] },
  { label: 'Bank i rachunki firmy', href: '/invoices/bank/accounts', words: ['bank', 'wyciag', 'rachun'] },
  { label: 'Dostępy firmy i uprawnienia', href: '/settings', words: ['dostep', 'uprawnien'] },
]

/** Tekst z polecenia → postać do porównań (małe litery, bez znaków diakrytycznych). */
export function flatText(s: string): string {
  return ` ${s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `
}

/**
 * Moduły pasujące do polecenia („włącz magazyn”, „chcę zarządzać pracownikami”) – najlepsze najpierw.
 * Liczy się najdłuższe trafione słowo (np. „wz od dostawców” wygrywa z „wz”). Nazwa modułu też pasuje.
 */
export function findModules(query: string): ModuleKey[] {
  return scoreModules(query).map(s => s.key)
}

/** Jak findModules, z długością trafionego słowa (do porównania z zakładkami – lib/modules/tabs.ts). */
export function scoreModules(query: string): { key: ModuleKey; score: number }[] {
  const q = flatText(query)
  if (!q.trim()) return []
  const scored: { key: ModuleKey; score: number }[] = []
  for (const m of MODULES) {
    const words = [flatText(m.label).trim(), ...MODULE_INFO[m.key].words]
    let best = 0
    for (const w of words) {
      const needle = ` ${w.trim()}`
      if (needle.trim().length >= 2 && q.includes(needle)) best = Math.max(best, needle.length)
    }
    if (best) scored.push({ key: m.key, score: best })
  }
  return scored.sort((a, b) => b.score - a.score)
}

/** Obszar rdzenia pasujący do polecenia (np. „wyłącz KSeF”) – do wyjaśnienia, że tego nie da się wyłączyć. */
export function findCoreArea(query: string): (typeof CORE_AREAS)[number] | null {
  const q = flatText(query)
  return CORE_AREAS.find(a => a.words.some(w => q.includes(` ${w}`))) ?? null
}

/** Moduły podrzędne (część danego modułu), np. Kadry → Legalizacja pobytu. */
export function moduleChildren(key: ModuleKey): ModuleKey[] {
  return (Object.entries(MODULE_PARENT) as [ModuleKey, ModuleKey][]).filter(([, p]) => p === key).map(([c]) => c)
}

/** Branże z onboardingu, którym moduł jest polecany (lib/onboarding/rules.ts → INDUSTRY_MODULES). */
export function moduleIndustries(key: ModuleKey): IndustryKey[] {
  return (Object.keys(INDUSTRY_MODULES) as IndustryKey[]).filter(i => INDUSTRY_MODULES[i].includes(key))
}

export interface ModuleChange {
  key: ModuleKey
  on: boolean
  /** Zmiany wykonywane razem z tą (np. włączenie Legalizacji włącza też Kadry) */
  together: { key: ModuleKey; on: boolean }[]
  /** Moduły podrzędne, które znikną razem z wyłączanym (ich własne ustawienie zostaje) */
  hiddenChildren: ModuleKey[]
  /** Nic się nie zmieni (już jest w tym stanie) */
  noop: boolean
}

/**
 * Co się stanie po włączeniu / wyłączeniu modułu przy obecnych ustawieniach firmy (`disabled` z bazy).
 * Włączenie modułu podrzędnego włącza też nadrzędny (bez niego podrzędny i tak byłby wyłączony – moduleFlags).
 */
export function planModuleChange(disabled: readonly string[], key: ModuleKey, on: boolean): ModuleChange {
  const flags = moduleFlags(disabled)
  const off = new Set(disabled)
  const parent = MODULE_PARENT[key]
  const together: { key: ModuleKey; on: boolean }[] = []
  if (on && parent && off.has(parent)) together.push({ key: parent, on: true })
  const hiddenChildren = on ? [] : moduleChildren(key).filter(c => flags[c])
  const noop = flags[key] === on && together.length === 0
  return { key, on, together, hiddenChildren, noop }
}

/** Zmiany do zapisu (moduł + zmiany razem z nim) jako mapa dla setCompanyModules / PUT /api/company-modules. */
export function changeMap(c: ModuleChange): Partial<Record<ModuleKey, boolean>> {
  const out: Partial<Record<ModuleKey, boolean>> = { [c.key]: c.on }
  for (const t of c.together) out[t.key] = t.on
  return out
}

/** Jedno zdanie o skutkach zmiany – na karcie potwierdzenia MiSKi i w odpowiedzi. */
export function describeModuleChange(c: ModuleChange): string {
  const label = moduleLabel(c.key)
  if (c.noop) return `Moduł „${label}” jest już ${c.on ? 'włączony' : 'wyłączony'}.`
  const parts = [
    c.on
      ? `Moduł „${label}” pojawi się w menu dla wszystkich osób w firmie (zgodnie z ich uprawnieniami).`
      : `Moduł „${label}” zniknie z menu dla wszystkich osób w firmie oprócz księgowej. Zapisane dane zostają i wrócą po ponownym włączeniu.`,
  ]
  if (c.together.length)
    parts.push(`Razem z nim włączy się: ${c.together.map(t => `„${moduleLabel(t.key)}”`).join(', ')}.`)
  if (c.hiddenChildren.length)
    parts.push(`Zniknie też: ${c.hiddenChildren.map(k => `„${moduleLabel(k)}”`).join(', ')} (część tego modułu).`)
  return parts.join(' ')
}

/** Moduły polecane branży, które firma ma wyłączone (do „Co polecasz mojej firmie?”). */
export function recommendedOff(industry: IndustryKey, flags: ModuleFlags): ModuleKey[] {
  return (INDUSTRY_MODULES[industry] as ModuleKey[]).filter(k => k in flags && !flags[k])
}

export function industryLabel(industry: IndustryKey): string {
  return INDUSTRIES[industry]
}
