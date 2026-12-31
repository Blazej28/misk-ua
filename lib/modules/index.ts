import { PL_ONLY_MODULES } from '@/lib/country/ua/pl-only'
import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'
/**
 * Moduły dodatkowe programu, które właściciel firmy może wyłączyć w Ustawieniach programu.
 *
 * Rdzeń (zawsze włączony): faktury sprzedaży i zakupu, KSeF, produkty i usługi, dokumenty,
 * wyciągi bankowe i rachunki, podatki i ZUS, rejestry VAT/JPK, wiadomości, powiadomienia, dostępy firmy.
 *
 * W bazie trzymamy listę WYŁĄCZONYCH modułów (companies.disabled_modules). Moduły włączane na życzenie
 * (site_workers, cash_register, kurierzy, tire_storage, vehicle_history, service_orders, complaints, job_time, fuel_cards, equipment_rental, rentals, recipes, passes, notary, work_agency, bookings, tools) są w domyślnej wartości kolumny, więc nowa firma ma je wyłączone.
 */
const ALL_MODULES = [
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
    label: 'Protokoły odbioru robót',
    hint: 'Protokoły odbioru robót sporządzane przez protokolantów, ich zatwierdzanie i faktura z protokołu. Wyłączenie chowa menu i powiadomienia, protokolanci nie wyślą nowych protokołów. Zapisane protokoły zostają.',
  },
  {
    key: 'product_cards',
    label: 'Karty produktów (numery seryjne)',
    hint: 'Każdy wyprodukowany wyrób ma kartę z numerem seryjnym: z jakich materiałów (partia, świadectwo, atest), kto i kiedy wykonał etapy, wyniki kontroli, gwarancja i niezgodności. Wydruk „Komplet dokumentów” dla klienta po polsku albo angielsku.',
  },
  {
    key: 'purchase_orders',
    label: 'Zamówienia zakupu',
    hint: 'Zamówienia do dostawców z pozycjami, MPK i projektem, zatwierdzanie według progów kwotowych i sprawdzenie zgodności zamówienie – WZ od dostawcy – faktura zakupu.',
  },
  {
    key: 'nonconformities',
    label: 'Niezgodności i reklamacje',
    hint: 'Rejestr niezgodności z produkcji, reklamacji do dostawców, od klientów i szkód w transporcie: zdjęcia, przyczyna, działanie korygujące, odpowiedzialny i termin.',
  },
  {
    key: 'offers',
    label: 'Oferty',
    hint: 'Oferty dla klientów z pozycjami z cennika usług, wydruk i faktura z oferty.',
  },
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
    key: 'vehicle_history',
    label: 'Historia pojazdów (detailing, myjnia)',
    hint: 'Dla detailingu, myjni, oklejania, konserwacji podwozia i wygłuszania: każde auto klienta pod numerem rejestracyjnym z pełną historią – mycia, sprzątania, oklejanie, powłoki, konserwacja podwozia, wygłuszenie, zamontowane elementy, drobne naprawy, przebieg, zdjęcia przed i po, uszkodzenia przy przyjęciu, faktury i rachunki, gwarancje i terminy następnych wizyt. Pracownicy bez konta wysyłają zdjęcia na WhatsAppie. Zapisane dane zostają po wyłączeniu.',
  },
  {
    key: 'service_orders',
    label: 'Zlecenia serwisowe (karta naprawy)',
    hint: 'Dla warsztatów i serwisów: przyjęcie auta lub sprzętu do naprawy, karta zlecenia z usterką, diagnozą, częściami (także prosto z magazynu) i robocizną, statusy od przyjęcia do wydania, link dla klienta ze statusem i zgodą na koszt, wydruk potwierdzenia przyjęcia i faktura ze zlecenia. Zapisane zlecenia zostają po wyłączeniu.',
  },
  {
    key: 'complaints',
    label: 'Gwarancje i reklamacje',
    hint: 'Dla sklepów i sprzedawców: rejestr reklamacji klientów z terminem odpowiedzi (14 dni dla konsumenta) i przypomnieniem, dane z faktury sprzedaży, decyzja, wydruk zgłoszenia i pisma z odpowiedzią, korekta faktury albo zlecenie naprawy. Zapisane reklamacje zostają po wyłączeniu.',
  },
  {
    key: 'job_time',
    label: 'Czas pracy na zleceniach',
    hint: 'Godziny pracowników na zleceniach i projektach: kto, kiedy, ile i co zrobił, koszt robocizny i stawka dla klienta, sumy na zlecenie, faktura za godziny, robocizna na karcie zlecenia serwisowego i zestawienie do wydruku. Zapisane godziny zostają po wyłączeniu.',
  },
  {
    key: 'fuel_cards',
    label: 'Karty paliwowe',
    hint: 'Zestawienie transakcji od operatora kart (Orlen, Shell, BP, Circle K, DKV i inne, plik CSV lub Excel): tankowania trafiają do historii aut, spalanie i koszt kilometra liczą się same, karty mają przypisane auto i kierowcę, a powtórzony plik nic nie dubluje. Zapisane transakcje zostają po wyłączeniu.',
  },
  {
    key: 'equipment_rental',
    label: 'Wypożyczalnia sprzętu',
    hint: 'Sprzęt do wypożyczania ze stawką za dzień i liczbą sztuk, rezerwacje z kontrolą, czy sprzęt jest wolny, umowa i protokoły wydania i zwrotu do druku, kaucje, rozliczenie za dni, faktura i przypomnienia o zwrotach. Zapisane wypożyczenia zostają po wyłączeniu.',
  },
  {
    key: 'rentals',
    label: 'Najem lokali i rozliczanie mediów',
    hint: 'Lokale i najemcy, czynsz i stałe opłaty co miesiąc, media z odczytu licznika albo faktury dostawcy, faktura jednym kliknięciem, zestawienie dla najemcy, kaucje, zaległości i przypomnienia o końcu umowy. Zapisane rozliczenia zostają po wyłączeniu.',
  },
  {
    key: 'recipes',
    label: 'Receptury i koszt dania',
    hint: 'Receptury z półproduktami i ubytkami, koszt porcji z cen na fakturach zakupu, food cost i podpowiedź ceny, a zapisana sprzedaż dnia zdejmuje składniki z magazynu. Zapisane receptury zostają po wyłączeniu.',
  },
  {
    key: 'passes',
    label: 'Karnety i pakiety usług',
    hint: 'Karnety i pakiety na wejścia albo zabiegi: rodzaje z ceną i ważnością, sprzedaż klientowi, licznik wykorzystanych wejść, wpłaty, faktura i przypomnienie, gdy karnet się kończy. Zapisane karnety zostają po wyłączeniu.',
  },
  {
    key: 'work_agency',
    label: 'Agencja pracy',
    hint: 'Dla agencji pracy tymczasowej i pośrednictwa: kroki od wpisu do KRAZ do pierwszej umowy, kandydaci, zamówienia firm, zatrudnienie do Kadr bez przepisywania danych, limit 18 miesięcy u jednej firmy, ostrzeżenia przy cudzoziemcach, dokumenty i informacja roczna do marszałka. Wymaga Kadr. Zapisane dane zostają po wyłączeniu.',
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

export type ModuleKey = (typeof ALL_MODULES)[number]['key']
const isPlOnlyModule = (k: ModuleKey) => (PL_ONLY_MODULES as readonly ModuleKey[]).includes(k)
/** Moduły dostępne w tej wersji (bez opartych na prawie PL). */
export const MODULES = ALL_MODULES.filter(m => !isPlOnlyModule(m.key))
export const MODULE_KEYS = MODULES.map(m => m.key) as ModuleKey[]

export type ModuleFlags = Record<ModuleKey, boolean>

export function isModuleKey(v: unknown): v is ModuleKey {
  return typeof v === 'string' && (MODULE_KEYS as string[]).includes(v)
}

/** Z listy wyłączonych (z bazy) robi mapę włączony/wyłączony; nieznane wpisy są pomijane. */
export function moduleFlags(disabled: readonly string[] | null | undefined): ModuleFlags {
  const off = new Set(disabled ?? [])
  const flags = Object.fromEntries(
    ALL_MODULES.map(m => [m.key, !off.has(m.key) && !isPlOnlyModule(m.key)]),
  ) as ModuleFlags
  // moduły będące częścią innego: wyłączenie nadrzędnego wyłącza też podrzędny
  for (const [child, parent] of Object.entries(MODULE_PARENT) as [ModuleKey, ModuleKey][])
    if (!flags[parent]) flags[child] = false
  return flags
}

/**
 * Moduły pilotażowe (autorskie dla jednej firmy): włącza i wyłącza tylko superadmin
 * (Panel superadmina → Onboarding firm); inne firmy nie widzą ich w Ustawieniach programu.
 * Obecnie brak (Narzędzia dostępne dla wszystkich firm, onboarding włącza je budowlance).
 */
export const SUPERADMIN_ONLY_MODULES: readonly ModuleKey[] = []
export const isSuperAdminOnlyModule = (k: ModuleKey) => SUPERADMIN_ONLY_MODULES.includes(k)

/** Moduł podrzędny → nadrzędny (np. legalizacja pobytu jest częścią Kadr). */
export const MODULE_PARENT: Partial<Record<ModuleKey, ModuleKey>> = {
  legalization: 'hr',
  work_agency: 'hr',
  site_workers: 'projects',
}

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
  [/^\/produkcja\/karty(\/|$)/, 'product_cards'],
  [/^\/produkcja\/zamowienia(\/|$)/, 'purchase_orders'],
  [/^\/produkcja\/niezgodnosci(\/|$)/, 'nonconformities'],
  [/^\/przechowalnia(\/|$)/, 'tire_storage'],
  [/^\/historia-pojazdow(\/|$)/, 'vehicle_history'],
  [/^\/zlecenia(\/|$)/, 'service_orders'],
  [/^\/reklamacje(\/|$)/, 'complaints'],
  [/^\/czas-zlecen(\/|$)/, 'job_time'],
  [/^\/karty-paliwowe(\/|$)/, 'fuel_cards'],
  [/^\/wypozyczalnia(\/|$)/, 'equipment_rental'],
  [/^\/najem(\/|$)/, 'rentals'],
  [/^\/receptury(\/|$)/, 'recipes'],
  [/^\/karnety(\/|$)/, 'passes'],
  [/^\/agencja-pracy(\/|$)/, 'work_agency'],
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
