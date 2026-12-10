import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'

/**
 * Moduły dodatkowe programu, które właściciel firmy może wyłączyć w Ustawieniach programu.
 *
 * Rdzeń (zawsze włączony): faktury sprzedaży i zakupu, KSeF, produkty i usługi, dokumenty,
 * wyciągi bankowe i rachunki, podatki i ZUS, rejestry VAT/JPK, wiadomości, powiadomienia, dostępy firmy.
 *
 * W bazie trzymamy listę WYŁĄCZONYCH modułów (companies.disabled_modules). Moduły włączane na życzenie
 * (site_workers, cash_register) są w domyślnej wartości kolumny, więc nowa firma ma je wyłączone.
 */
export const MODULES = [
  {
    key: 'recurring',
    label: 'Faktury cykliczne',
    hint: 'Harmonogramy faktur wystawianych co miesiąc. Wyłączenie wstrzymuje też automatyczne wystawianie.',
  },
  {
    key: 'projects',
    label: 'Projekty i zakresy',
    hint: 'Projekty, umowy, budżety i zakresy prac. Znika też pole „Projekt” i podział pozycji przy fakturach.',
  },
  {
    key: 'site_workers',
    label: 'Pracownicy na budowach',
    hint: 'Część Projektów: pracownicy (własni, zewnętrzni, podwykonawcy) wysyłają MiSKA na WhatsAppie godziny, rachunki i zdjęcia z budowy. Wpisy trafiają do Dziennika budowy w projekcie, a Ty przenosisz je do kosztów. Wpisy zostają po wyłączeniu.',
  },
  {
    key: 'retention',
    label: 'Kaucje gwarancyjne',
    hint: 'Kaucje zatrzymywane przez zamawiającego, ich zwroty i przypomnienia o terminach. Faktury z już zapisaną kaucją dalej ją pokazują.',
  },
  {
    key: 'cash_register',
    label: 'Kasa fiskalna',
    hint: 'Raporty sprzedaży z kasy fiskalnej (wgranie zdjęcia raportu albo wpis ręczny) w Fakturach sprzedaży. Liczą się w VAT, JPK i księdze. Wyłączenie chowa kartę „Sprzedaż z kasy fiskalnej”; zapisane raporty zostają w rozliczeniach.',
  },
  { key: 'warehouse', label: 'Magazyn', hint: 'Stany magazynowe i ruchy towarów.' },
  {
    key: 'site_protocols',
    label: 'Protokoły od protokolantów',
    hint: 'Protokoły odbioru robót sporządzane przez protokolantów, ich zatwierdzanie i faktura z protokołu. Wyłączenie chowa menu i powiadomienia, protokolanci nie wyślą nowych protokołów. Zapisane protokoły zostają.',
  },
  { key: 'offers', label: 'Oferty', hint: 'Oferty dla klientów z pozycjami z cennika usług, wydruk i faktura z oferty.' },
  {
    key: 'wz',
    label: 'Видаткові накладні',
    hint: 'Видаткові накладні для покупців: друк з цінами або без, рахунок за однією чи кількома накладними. Працює незалежно від комерційних пропозицій.',
  },
  {
    key: 'wz_received',
    label: 'Накладні від постачальників',
    hint: 'Накладні, отримані від постачальників: фото або файл, опис позицій, прив’язка до проєкту, зв’язок з рахунком постачальника. Працює незалежно від видаткових накладних і від Проєктів. Збережені накладні залишаються після вимкнення.',
  },
  {
    key: 'tire_storage',
    label: TIRES_T.module,
    hint: TIRES_T.moduleHint,
  },
  {
    key: 'bookings',
    label: BOOKINGS_T.module,
    hint: BOOKINGS_T.moduleHint,
  },
  {
    key: 'hr',
    label: 'Kadry i płace',
    hint: 'Pracownicy, umowy, listy obecności i rachunki, nieobecności, listy płac.',
  },
  {
    key: 'legalization',
    label: 'Legalizacja pobytu cudzoziemców',
    hint: 'Część Kadr: przewodnik zatrudniania cudzoziemców, kalkulator 90/180, pola obywatelstwa i terminów w kartotece, alerty i przypomnienia o końcu pobytu lub prawa do pracy. Wpisane dane zostają.',
  },
  { key: 'reports', label: 'Zestawienia', hint: 'Wydatki według kategorii, opłacalność projektów, koszty ogólne.' },
  { key: 'insurance', label: 'Polisy', hint: 'Polisy ubezpieczeniowe firmy z przypomnieniami o płatnościach.' },
  { key: 'whatsapp', label: 'WhatsApp', hint: 'Dokumenty i wiadomości przysyłane przez WhatsApp.' },
  { key: 'si_msk', label: 'MiSKA', hint: 'Osobista asystentka Twojej firmy (SI), odpowiada na pytania o dane firmy.' },
  {
    key: 'referral',
    label: 'Program polecający',
    hint: 'Pozycja „Program polecający” w menu pod MiSKĄ: własny link polecający, polecone firmy i prowizje. Każda osoba widzi tylko swoje polecenia. Wyłączenie chowa pozycję w menu tej firmy; naliczone prowizje zostają.',
  },
  { key: 'vehicles', label: 'Pojazdy', hint: 'Samochody firmowe, przeglądy, ubezpieczenia i koszty aut.' },
  {
    key: 'leases',
    label: 'Leasingi',
    hint: 'Umowy leasingowe, harmonogram rat, wykup i przypomnienia. Zapisane leasingi zostają po wyłączeniu.',
  },
  {
    key: 'contracts',
    label: 'Umowy firmy',
    hint: 'Umowy z klientami i dostawcami z terminami i przypomnieniami (Moje dokumenty → Umowy). Zapisane umowy zostają po wyłączeniu.',
  },
  {
    key: 'app_footer',
    label: 'Informacja o aplikacji na dokumentach',
    hint: 'Dopisek „Wygenerowano za pomocą aplikacji MiSKA – mojasuperksiegowa.pl” na fakturach i w linku dla nabywcy. Wyłącz, aby go ukryć.',
  },
] as const

export type ModuleKey = (typeof MODULES)[number]['key']
export const MODULE_KEYS = MODULES.map(m => m.key) as ModuleKey[]

export type ModuleFlags = Record<ModuleKey, boolean>

export function isModuleKey(v: unknown): v is ModuleKey {
  return typeof v === 'string' && (MODULE_KEYS as string[]).includes(v)
}

/** Z listy wyłączonych (z bazy) robi mapę włączony/wyłączony; nieznane wpisy są pomijane. */
export function moduleFlags(disabled: readonly string[] | null | undefined): ModuleFlags {
  const off = new Set(disabled ?? [])
  const flags = Object.fromEntries(MODULE_KEYS.map(k => [k, !off.has(k)])) as ModuleFlags
  // moduły będące częścią innego: wyłączenie nadrzędnego wyłącza też podrzędny
  for (const [child, parent] of Object.entries(MODULE_PARENT) as [ModuleKey, ModuleKey][]) if (!flags[parent]) flags[child] = false
  return flags
}

/** Moduł podrzędny → nadrzędny (np. legalizacja pobytu jest częścią Kadr). */
export const MODULE_PARENT: Partial<Record<ModuleKey, ModuleKey>> = { legalization: 'hr', site_workers: 'projects' }

/** Czyści listę wyłączonych modułów z żądania (tylko znane klucze, bez powtórzeń). */
export function cleanDisabledModules(v: unknown): ModuleKey[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter(isModuleKey))]
}

export function moduleLabel(key: ModuleKey): string {
  return MODULES.find(m => m.key === key)?.label ?? key
}

/** Moduł, do którego należy strona aplikacji (do ukrywania menu i blokady strony). */
const PAGE_MODULES: [RegExp, ModuleKey][] = [
  [/^\/invoices\/recurring(\/|$)/, 'recurring'],
  [/^\/invoices\/projects\/pracownicy(\/|$)/, 'site_workers'],
  [/^\/invoices\/projects(\/|$)/, 'projects'],
  [/^\/invoices\/wz-od-dostawcow(\/|$)/, 'wz_received'],
  [/^\/invoices\/warehouse(\/|$)/, 'warehouse'],
  [/^\/invoices\/offers(\/|$)/, 'offers'],
  [/^\/invoices\/wz(\/|$)/, 'wz'],
  [/^\/invoices\/(protokoly-robot|zostan-protokolantem)(\/|$)/, 'site_protocols'],
  [/^\/przechowalnia(\/|$)/, 'tire_storage'],
  [/^\/wizyty(\/|$)/, 'bookings'],
  [/^\/hr\/legalizacja(\/|$)/, 'legalization'],
  [/^\/hr(\/|$)/, 'hr'],
  [/^\/client\/reports(\/|$)/, 'reports'],
  [/^\/(client\/)?insurance(\/|$)/, 'insurance'],
  [/^\/si-msk(\/|$)/, 'si_msk'],
  [/^\/program-polecajacy(\/|$)/, 'referral'],
  [/^\/(client\/)?(vehicles|pojazdy)(\/|$)/, 'vehicles'],
  [/^\/client\/leases(\/|$)/, 'leases'],
  [/^\/client\/contracts(\/|$)/, 'contracts'],
]

export function moduleForPath(pathname: string): ModuleKey | null {
  return PAGE_MODULES.find(([re]) => re.test(pathname))?.[1] ?? null
}
