/**
 * Legalizacja pobytu i pracy cudzoziemców: dane do przewodnika w Kadrach (/hr/legalizacja).
 *
 * Wszystko, co zależy od przepisów (listy państw, opłaty, terminy, dokumenty, źródła), jest tutaj,
 * żeby przy zmianie prawa poprawić dane, a nie logikę. Logika jest w assess.ts.
 * Źródło: prezentacja biura „Legalizacja cudzoziemców — pobyt i praca” (stan prawny 18.08.2026 r.)
 * oraz rozporządzenie MRPiPS z 31.07.2026 r. (Dz.U. 2026 poz. 1072), obowiązujące od 22.08.2026 r.
 */

/** Data stanu prawnego pokazywana na stronie. Zmień przy każdej aktualizacji danych. */
export const LEGAL_STATE = {
  date: '2026-08-22',
  note: 'Prezentacja biura (stan na 18.08.2026 r.) uzupełniona o rozporządzenie Dz.U. 2026 poz. 1072 (od 22.08.2026 r.).',
}

export type SourceId =
  | 'ustawa-praca'
  | 'ustawa-cudzoziemcy'
  | 'ustawa-ochrona'
  | 'ustawa-ue'
  | 'ustawa-wygaszenie-ua'
  | 'ustawa-karta-polaka'
  | 'ustawa-tymczasowi'
  | 'ustawa-delegowanie'
  | 'ustawa-oplata-skarbowa'
  | 'kodeks-pracy'
  | 'kodeks-schengen'
  | 'rozp-oswiadczenia'
  | 'rozp-dokumenty'
  | 'rozp-oplaty'
  | 'rozp-sezonowe'
  | 'rozp-1072'
  | 'rozp-placa-minimalna'

export const SOURCES: Record<SourceId, string> = {
  'ustawa-praca':
    'Ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026 r.)',
  'ustawa-cudzoziemcy': 'Ustawa z 12.12.2013 r. o cudzoziemcach',
  'ustawa-ochrona': 'Ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP',
  'ustawa-ue': 'Ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin',
  'ustawa-wygaszenie-ua':
    'Ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (…) (Dz.U. 2026 poz. 203)',
  'ustawa-karta-polaka': 'Ustawa z 7.09.2007 r. o Karcie Polaka',
  'ustawa-tymczasowi': 'Ustawa z 9.07.2003 r. o zatrudnianiu pracowników tymczasowych',
  'ustawa-delegowanie': 'Ustawa z 10.06.2016 r. o delegowaniu pracowników w ramach świadczenia usług',
  'ustawa-oplata-skarbowa': 'Ustawa z 16.11.2006 r. o opłacie skarbowej',
  'kodeks-pracy': 'Ustawa z 26.06.1974 r. – Kodeks pracy',
  'kodeks-schengen': 'Rozporządzenie (UE) 2016/399 – kodeks graniczny Schengen',
  'rozp-oswiadczenia': 'Rozporządzenie MRPiPS z 21.11.2025 r. w sprawie państw objętych oświadczeniami (Dz.U. 2025 poz. 1617)',
  'rozp-dokumenty':
    'Rozporządzenie MRPiPS z 20.11.2025 r. w sprawie dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629)',
  'rozp-oplaty':
    'Rozporządzenie MRPiPS z 20.11.2025 r. w sprawie opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  'rozp-sezonowe':
    'Rozporządzenie RM z 25.11.2025 r. w sprawie działalności, w których wydaje się zezwolenia na pracę sezonową (Dz.U. 2025 poz. 1654)',
  'rozp-1072':
    'Rozporządzenie MRPiPS z 31.07.2026 r. w sprawie wykazu państw, których obywatele posiadający zezwolenie na pracę nie są uprawnieni do wykonywania pracy w czasie pobytu na terytorium RP w ramach ruchu bezwizowego (Dz.U. 2026 poz. 1072)',
  'rozp-placa-minimalna':
    'Rozporządzenie Rady Ministrów w sprawie wysokości minimalnego wynagrodzenia za pracę oraz minimalnej stawki godzinowej w 2026 r.',
}

// ---------------------------------------------------------------------------------------------
// Państwa

export type CountryGroup = 'eu' | 'eea' | 'statement' | 'third'

export interface Country {
  code: string
  name: string
  group: CountryGroup
}

const EU = 'AT Austria|BE Belgia|BG Bułgaria|HR Chorwacja|CY Cypr|CZ Czechy|DK Dania|EE Estonia|FI Finlandia|FR Francja|GR Grecja|ES Hiszpania|IE Irlandia|LT Litwa|LU Luksemburg|LV Łotwa|MT Malta|NL Niderlandy|DE Niemcy|PT Portugalia|RO Rumunia|SK Słowacja|SI Słowenia|SE Szwecja|HU Węgry|IT Włochy'
/** EOG poza UE i Szwajcaria: w praktyce jak UE (bez oświadczenia i zezwolenia). */
const EEA = 'NO Norwegia|IS Islandia|LI Liechtenstein|CH Szwajcaria'
/** Państwa objęte procedurą oświadczenia od 1.12.2025 r. (Dz.U. 2025 poz. 1617). */
const STATEMENT = 'AM Armenia|BY Białoruś|MD Mołdawia|UA Ukraina'
/** Pozostałe państwa trzecie najczęściej spotykane w biurze. Każde inne → „Inne państwo spoza UE”. */
const THIRD =
  'GE Gruzja|RU Rosja|CO Kolumbia|VE Wenezuela|IN Indie|NP Nepal|PH Filipiny|UZ Uzbekistan|KZ Kazachstan|KG Kirgistan|TJ Tadżykistan|TM Turkmenistan|AZ Azerbejdżan|TR Turcja|VN Wietnam|BD Bangladesz|LK Sri Lanka|PK Pakistan|ID Indonezja|CN Chiny|GB Wielka Brytania|US Stany Zjednoczone|XX Inne państwo spoza UE'

const parse = (s: string, group: CountryGroup): Country[] =>
  s.split('|').map(x => ({ code: x.slice(0, 2), name: x.slice(3), group }))

export const COUNTRIES: Country[] = [
  ...parse(EU, 'eu'),
  ...parse(EEA, 'eea'),
  ...parse(STATEMENT, 'statement'),
  ...parse(THIRD, 'third'),
]

export const COUNTRY_GROUP_LABELS: Record<CountryGroup, string> = {
  eu: 'Unia Europejska',
  eea: 'EOG poza UE i Szwajcaria',
  statement: 'Grupa II: oświadczenie (Armenia, Białoruś, Mołdawia, Ukraina)',
  third: 'Grupa III: inne państwa trzecie',
}

export const countryByCode = (code: string | null | undefined) => COUNTRIES.find(c => c.code === code) ?? null

/**
 * Dz.U. 2026 poz. 1072: obywatele tych państw w ruchu bezwizowym nie mogą pracować na podstawie
 * zezwolenia na pracę. Przepis przejściowy (§ 2): kto z zezwoleniem zaczął pracę w ruchu bezwizowym
 * przed `from`, może ją kontynuować do końca tego pobytu bezwizowego.
 */
export const VISA_FREE_PERMIT_BAN = {
  countries: ['VE', 'GE', 'CO'],
  from: '2026-08-22',
  announced: '2026-08-07',
  source: 'rozp-1072' as SourceId,
}

/** Państwa, dla których nie ma nowych oświadczeń (dawniej były w katalogu albo często o to pytają). */
export const NO_STATEMENT_NOTES: Record<string, string> = {
  GE: 'Gruzja: od 1.12.2025 r. brak nowych oświadczeń. Stare oświadczenia ocenia się według przepisów przejściowych i okresu ich ważności.',
  RU: 'Rosja: brak nowych oświadczeń. Potrzebny legalny pobyt i zezwolenie na pracę albo konkretne zwolnienie.',
}

// ---------------------------------------------------------------------------------------------
// Opłaty i terminy

export const FEES = {
  statement: 400,
  permitUpTo3m: 200,
  permitOver3m: 400,
  posting: 800,
  seasonal: 100,
  cukrPermit: 340,
  cukrCard: 100,
}

export const MIN_WAGE_2026 = { monthly: 4806, hourly: 31.4 }

/** Ruch bezwizowy / wiza C: maks. 90 dni w każdym ruchomym okresie 180 dni. */
export const SCHENGEN_SHORT_STAY = { maxDays: 90, windowDays: 180 }

// ---------------------------------------------------------------------------------------------
// Tytuł pobytowy (sytuacja cudzoziemca)

/**
 * Jak tytuł pobytowy wpływa na prawo do pracy:
 *  free   – dostęp do rynku pracy bez zezwolenia (na zasadach ustawy)
 *  own    – sam dokument obejmuje pracę (np. pobyt czasowy i praca: u wskazanego pracodawcy i na warunkach decyzji)
 *  basis  – legalizuje tylko pobyt, praca wymaga osobnej podstawy (oświadczenie, zezwolenie…)
 *  check  – zależy od konkretnej decyzji/statusu: sprawdzić dokument, w razie braku dostępu jak „basis”
 *  none   – brak legalnego pobytu: nie dopuszczamy do pracy
 */
export type StayAccess = 'free' | 'own' | 'basis' | 'check' | 'none'

export interface StayType {
  key: string
  label: string
  /** Tylko dla tych grup / państw (puste = wszystkie spoza UE/EOG). */
  onlyCountries?: string[]
  forGroups?: CountryGroup[]
  access: StayAccess
  points: string[]
  sources: SourceId[]
}

export const STAY_TYPES: StayType[] = [
  {
    key: 'eu',
    label: 'Obywatel UE / EOG / Szwajcarii (dowód osobisty lub paszport)',
    forGroups: ['eu', 'eea'],
    access: 'free',
    points: [
      'Do 3 miesięcy pobyt na zasadach swobodnego przepływu.',
      'Powyżej 3 miesięcy rejestracja pobytu, gdy spełnione są przesłanki.',
      'Nie mylić z zezwoleniem rezydenta długoterminowego UE (to dla obywateli państw trzecich).',
    ],
    sources: ['ustawa-ue'],
  },
  {
    key: 'visa_free',
    label: 'Ruch bezwizowy (paszport biometryczny, 90/180)',
    access: 'basis',
    points: [
      'Maks. 90 dni w ruchomym okresie 180 dni. Dzień wjazdu i dzień wyjazdu liczą się jako dni pobytu, a kilkudniowy wyjazd nie resetuje limitu.',
      'Ruch bezwizowy legalizuje pobyt krótkoterminowy, nie pracę.',
      'Sprawdź, czy obywatel tego państwa w ogóle korzysta z ruchu bezwizowego i czy spełnia warunki wjazdu (ważny dokument podróży).',
    ],
    sources: ['kodeks-schengen', 'ustawa-cudzoziemcy'],
  },
  {
    key: 'visa_c',
    label: 'Wiza Schengen (C)',
    access: 'basis',
    points: [
      'Pobyt krótkoterminowy, typowo 90 dni w każdym okresie 180 dni.',
      'Wiza C sama w sobie nie legalizuje pracy.',
    ],
    sources: ['kodeks-schengen', 'ustawa-cudzoziemcy'],
  },
  {
    key: 'visa_d',
    label: 'Wiza krajowa (D)',
    access: 'basis',
    points: ['Wiza legalizuje pobyt na okres i w celu w niej wskazanym.', 'Praca wymaga odrębnej podstawy albo zwolnienia.'],
    sources: ['ustawa-cudzoziemcy'],
  },
  {
    key: 'single_permit',
    label: 'Karta pobytu: pobyt czasowy i praca',
    access: 'own',
    points: [
      'Jednolite zezwolenie pobytowo-pracownicze; wniosek składa cudzoziemiec do wojewody.',
      'Praca na warunkach i u podmiotu wskazanego w decyzji.',
      'Zmiana pracodawcy lub warunków wymaga oceny, czy potrzebna jest zmiana zezwolenia albo nowy wniosek.',
      'Opłata skarbowa i opłata za kartę wynikają z przepisów pobytowych (to nie są opłaty 200/400/800 zł za zezwolenie na pracę).',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-oplata-skarbowa'],
  },
  {
    key: 'blue_card',
    label: 'Niebieska Karta UE',
    access: 'own',
    points: ['Pobyt czasowy w celu pracy w zawodzie wymagającym wysokich kwalifikacji.', 'Praca na warunkach wynikających z zezwolenia; każdą zmianę pracy oceniamy osobno.'],
    sources: ['ustawa-cudzoziemcy'],
  },
  {
    key: 'temp_other',
    label: 'Karta pobytu: pobyt czasowy w innym celu (np. rodzina, studia)',
    access: 'check',
    points: [
      'Sprawdź w decyzji, czy tytuł pozwala na pracę bez zezwolenia.',
      'Jeżeli nie, praca wymaga podstawy właściwej dla narodowości (oświadczenie albo zezwolenie).',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'permanent',
    label: 'Pobyt stały',
    access: 'free',
    points: [
      'Zezwolenie bezterminowe; karta jako dokument ma własny okres ważności.',
      'Praca co do zasady bez zezwolenia (ustawowe zwolnienie).',
      'Sprawdź decyzję/kartę i ważność dokumentu, zachowaj kopię.',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'ltr',
    label: 'Rezydent długoterminowy UE (wydany w Polsce)',
    access: 'free',
    points: [
      'Zezwolenie bezterminowe, karta podlega okresowej wymianie.',
      'Dostęp do rynku pracy bez zezwolenia na zasadach ustawowych.',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'ukr',
    label: 'Ochrona czasowa (PESEL ze statusem UKR)',
    onlyCountries: ['UA'],
    access: 'basis',
    points: [
      'Beneficjenci ochrony czasowej są objęci ochroną do 4.03.2027 r.',
      'Wyjazd z Polski na ponad 30 dni może skutkować utratą statusu UKR (z ustawowymi wyjątkami). Status weryfikuj na bieżąco, nie tylko przy zatrudnieniu.',
      'Status UKR to nie to samo co karta CUKR.',
    ],
    sources: ['ustawa-ochrona', 'ustawa-wygaszenie-ua'],
  },
  {
    key: 'cukr',
    label: 'Karta CUKR (pobyt czasowy po ochronie czasowej)',
    onlyCountries: ['UA'],
    access: 'free',
    points: [
      'Zezwolenie na pobyt czasowy na szczególnych zasadach na 3 lata, karta z adnotacją „Poprzednio posiadacz ochrony czasowej”.',
      'Dostęp do rynku pracy bez dodatkowego zezwolenia na zasadach ustawy.',
      'Karta jest anulowana po wyjeździe z Polski na co najmniej 6 miesięcy.',
      `Opłaty: ${340} zł za zezwolenie + ${100} zł za kartę (łącznie 440 zł), z ewentualnymi zwolnieniami.`,
    ],
    sources: ['ustawa-wygaszenie-ua', 'ustawa-cudzoziemcy'],
  },
  {
    key: 'protection',
    label: 'Status uchodźcy / ochrona uzupełniająca',
    access: 'check',
    points: [
      'Każdy status oceniamy osobno: sprawdź konkretny dokument i przepis o dostępie do rynku pracy.',
      'Zachowaj dokumentację potwierdzającą zwolnienie, jeżeli ma zastosowanie.',
    ],
    sources: ['ustawa-ochrona', 'ustawa-praca'],
  },
  {
    key: 'humanitarian',
    label: 'Zgoda na pobyt humanitarny / pobyt tolerowany',
    access: 'check',
    points: ['Nie zakładaj, że wszystkie statusy działają identycznie: sprawdź dokument i przepis o dostępie do rynku pracy.'],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'other_schengen',
    label: 'Karta pobytu innego państwa Schengen',
    access: 'basis',
    points: [
      'Może umożliwiać krótki pobyt w Polsce (do 90 dni w 180), ale sama nie legalizuje zatrudnienia w Polsce.',
      'Prawo do podróży nie oznacza prawa do pracy w państwie odwiedzanym.',
    ],
    sources: ['kodeks-schengen', 'ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'none',
    label: 'Brak ważnego tytułu pobytowego',
    access: 'none',
    points: ['Brak legalnego pobytu = brak dopuszczenia do pracy, niezależnie od podstawy pracy.'],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
]

export const stayByKey = (key: string | null | undefined) => STAY_TYPES.find(s => s.key === key) ?? null

// ---------------------------------------------------------------------------------------------
// Rodzaj pracy

export const WORK_KINDS = [
  { key: 'standard', label: 'Zwykła praca u polskiego pracodawcy' },
  { key: 'agency', label: 'Praca tymczasowa przez agencję pracy' },
  { key: 'seasonal', label: 'Praca sezonowa (rolnictwo, ogrodnictwo, turystyka…)' },
  { key: 'function', label: 'Funkcja w zarządzie, prowadzenie spraw spółki, prokura' },
  { key: 'posting', label: 'Delegowanie przez firmę zagraniczną' },
] as const
export type WorkKind = (typeof WORK_KINDS)[number]['key']

// ---------------------------------------------------------------------------------------------
// Podstawy pracy (procedury)

export type WorkBasisKey =
  | 'free_movement'
  | 'statement'
  | 'notification_ua'
  | 'permit'
  | 'permit_function'
  | 'permit_posting'
  | 'permit_seasonal'
  | 'single_permit'
  | 'exempt'
  | 'karta_polaka'

export interface WorkBasis {
  key: WorkBasisKey
  title: string
  /** Krótka nazwa do kartoteki i list. */
  short: string
  who: string
  where: string
  fee: string
  timing: string
  duration: string
  documents: string[]
  steps: string[]
  deadlines: string[]
  sources: SourceId[]
}

export const WORK_BASES: Record<WorkBasisKey, WorkBasis> = {
  free_movement: {
    key: 'free_movement',
    title: 'Swobodny przepływ (UE / EOG / Szwajcaria)',
    short: 'UE/EOG/CH – bez zezwolenia',
    who: 'Pracodawca zatrudnia jak obywatela Polski',
    where: 'Nie składa się wniosku o legalizację pracy',
    fee: 'Brak',
    timing: 'Od razu',
    duration: 'Bez ograniczeń wynikających z legalizacji',
    documents: ['Ważny dowód osobisty albo paszport', 'Dane do umowy, ZUS i podatków', 'Kwalifikacje/uprawnienia, gdy zawód tego wymaga'],
    steps: ['Umowa zgodna z polskim prawem', 'BHP i badania, gdy wynikają z rodzaju zatrudnienia'],
    deadlines: [],
    sources: ['ustawa-ue', 'kodeks-pracy'],
  },
  statement: {
    key: 'statement',
    title: 'Oświadczenie o powierzeniu pracy',
    short: 'Oświadczenie (do 24 mies.)',
    who: 'Składa pracodawca (podmiot powierzający pracę)',
    where: 'Wyłącznie elektronicznie przez praca.gov.pl, do właściwego starosty (PUP), z podpisem elektronicznym',
    fee: `${FEES.statement} zł za jedno oświadczenie dla jednego cudzoziemca`,
    timing: 'Sprawa bez postępowania wyjaśniającego: w praktyce ok. 7 dni; z postępowaniem wyjaśniającym do 30 dni',
    duration: 'Praca maks. 24 miesiące w jednym oświadczeniu; początek pracy najpóźniej 6 miesięcy od złożenia. Kolejne oświadczenia bez obowiązku przerwy.',
    documents: [
      `Dowód opłaty ${FEES.statement} zł`,
      'Oświadczenie o niekaralności',
      'Dokument tożsamości pracodawcy, gdy wymagany',
      'Skany wymaganych stron ważnego dokumentu podróży cudzoziemca',
      'Dane zatrudnienia: stanowisko, miejsce pracy, rodzaj umowy, wymiar/liczba godzin, wynagrodzenie, okres pracy',
    ],
    steps: [
      'Praca nie może być pracą sezonową (ta ma osobną procedurę); główne miejsce pracy w Polsce',
      'Wynagrodzenie nie niższe niż dla porównywalnej pracy',
      'Pracę można zacząć po wpisie do ewidencji i przy legalnym pobycie',
      'Pisemna umowa przed dopuszczeniem do pracy, w wersji zrozumiałej dla cudzoziemca, gdy nie zna polskiego',
      'Przed powierzeniem pracy kopia umowy w języku polskim do organu (praca.gov.pl), gdy obowiązek wynika z ustawy',
      'Kopia dokumentu pobytowego przechowywana przez cały okres pracy',
    ],
    deadlines: [
      'Podjęcie pracy: informacja do PUP w ciągu 7 dni od rozpoczęcia pracy',
      'Niepodjęcie pracy: informacja w ciągu 14 dni od dnia rozpoczęcia wskazanego w oświadczeniu',
      'Wcześniejsze zakończenie i inne zdarzenia: zawiadomienie według katalogu ustawowego',
    ],
    sources: ['ustawa-praca', 'rozp-oswiadczenia', 'rozp-dokumenty', 'rozp-oplaty'],
  },
  notification_ua: {
    key: 'notification_ua',
    title: 'Powiadomienie o powierzeniu pracy obywatelowi Ukrainy',
    short: 'Powiadomienie (Ukraina)',
    who: 'Składa pracodawca po rozpoczęciu pracy',
    where: 'Elektronicznie przez praca.gov.pl, do właściwego PUP',
    fee: 'Bez opłaty',
    timing: 'W ciągu 7 dni od dnia rozpoczęcia pracy',
    duration: 'Na okres pracy, dopóki trwa podstawa pobytu (ochrona czasowa do 4.03.2027 r. albo inny legalny pobyt w okresie przejściowym)',
    documents: [
      'Ważny paszport lub właściwy dokument',
      'PESEL ze statusem UKR, jeżeli osoba korzysta z ochrony czasowej',
      'Wiza/karta/inny tytuł, jeżeli zatrudnienie opiera się na innym legalnym pobycie',
    ],
    steps: [
      'Przed pracą zawsze sprawdź legalny pobyt: powiadomienie legalizuje pracę, nie pobyt',
      'Dotyczy beneficjentów ochrony czasowej oraz, w okresie przejściowym, także legalnie przebywających obywateli Ukrainy bez ochrony czasowej',
      'Umowa, ZUS/podatki, BHP/badania, monitoring statusu pobytowego',
    ],
    deadlines: [
      'Pierwsze powiadomienie: 7 dni od rozpoczęcia pracy',
      'Ponowne powiadomienie przy zmianie rodzaju umowy, stanowiska/rodzaju pracy, zmniejszeniu wymiaru/godzin lub obniżeniu wynagrodzenia: 7 dni od zmiany',
    ],
    sources: ['ustawa-praca', 'ustawa-wygaszenie-ua', 'ustawa-ochrona'],
  },
  permit: {
    key: 'permit',
    title: 'Zezwolenie na pracę (polski podmiot powierzający pracę)',
    short: 'Zezwolenie na pracę',
    who: 'Składa polski podmiot powierzający pracę (pracodawca/agencja)',
    where: 'Elektronicznie przez praca.gov.pl, do właściwego wojewody',
    fee: `${FEES.permitUpTo3m} zł przy pracy do 3 miesięcy, ${FEES.permitOver3m} zł powyżej 3 miesięcy`,
    timing: 'Według toku postępowania u wojewody',
    duration: 'Na okres wskazany w decyzji',
    documents: ['Paszport cudzoziemca', 'Załączniki według ustawy i rozporządzenia w sprawie dokumentów', 'Dane o warunkach pracy'],
    steps: [
      'Po decyzji: umowa zgodna z warunkami zezwolenia',
      'Kopia umowy do organu przed pracą, gdy obowiązek ma zastosowanie',
      'Legalny pobyt sprawdzany oddzielnie',
      'Każda zmiana podmiotu, stanowiska, wynagrodzenia, wymiaru, miejsca/projektu wymaga kwalifikacji: brak działania / zawiadomienie / zmiana / nowy wniosek',
    ],
    deadlines: [],
    sources: ['ustawa-praca', 'rozp-dokumenty', 'rozp-oplaty'],
  },
  permit_function: {
    key: 'permit_function',
    title: 'Zezwolenie na pracę w związku z pełnieniem określonej funkcji',
    short: 'Zezwolenie – funkcja',
    who: 'Składa podmiot (spółka), w której cudzoziemiec pełni funkcję',
    where: 'Elektronicznie przez praca.gov.pl, do właściwego wojewody',
    fee: `${FEES.permitUpTo3m} zł do 3 miesięcy, ${FEES.permitOver3m} zł powyżej 3 miesięcy`,
    timing: 'Według toku postępowania u wojewody',
    duration: 'Na okres wskazany w decyzji',
    documents: ['Paszport', 'Dokumenty podmiotu', 'Dokument potwierdzający funkcję/umocowanie', 'Pozostałe załączniki wymagane przepisami'],
    steps: [
      'Dotyczy członka zarządu (w przypadkach z ustawy), prowadzenia spraw/reprezentacji wskazanych spółek, prokurenta – nie zwykłego stanowiska',
      'W określonych przypadkach przy krótkim pobycie związanym z funkcją zezwolenie nie jest wymagane: sprawdź przesłanki i limit ustawowy',
    ],
    deadlines: [],
    sources: ['ustawa-praca', 'rozp-dokumenty', 'rozp-oplaty'],
  },
  permit_posting: {
    key: 'permit_posting',
    title: 'Zezwolenie na pracę dla cudzoziemca delegowanego',
    short: 'Zezwolenie – delegowanie',
    who: 'Pracodawcą pozostaje podmiot zagraniczny, który deleguje cudzoziemca do Polski',
    where: 'Elektronicznie przez praca.gov.pl, do właściwego wojewody',
    fee: `${FEES.posting} zł`,
    timing: 'Według toku postępowania u wojewody',
    duration: 'Na okres wskazany w decyzji',
    documents: ['Dokumenty podmiotu zagranicznego', 'Podstawa zatrudnienia i delegowania', 'Warunki wykonywania pracy w Polsce', 'Dokumenty cudzoziemca'],
    steps: ['Ustal rzeczywisty model delegowania i relacje między podmiotami', 'Sprawdź obowiązki z przepisów o delegowaniu pracowników, jeżeli mają zastosowanie'],
    deadlines: [],
    sources: ['ustawa-praca', 'rozp-dokumenty', 'rozp-oplaty', 'ustawa-delegowanie'],
  },
  permit_seasonal: {
    key: 'permit_seasonal',
    title: 'Zezwolenie na pracę sezonową',
    short: 'Zezwolenie sezonowe',
    who: 'Składa pracodawca',
    where: 'Wniosek elektroniczny do starosty (PUP)',
    fee: `${FEES.seasonal} zł za wniosek`,
    timing: 'Według toku postępowania w PUP',
    duration: 'Na sezon wskazany w zezwoleniu',
    documents: ['Paszport cudzoziemca', 'Dane o pracy w działalności z rozporządzenia sezonowego'],
    steps: ['Tylko działalności z aktualnego rozporządzenia sezonowego', 'Nie zastępujemy pracy sezonowej oświadczeniem', 'Legalny pobyt musi istnieć równolegle'],
    deadlines: [],
    sources: ['ustawa-praca', 'rozp-oplaty', 'rozp-sezonowe'],
  },
  single_permit: {
    key: 'single_permit',
    title: 'Praca na podstawie zezwolenia na pobyt czasowy i pracę',
    short: 'Pobyt czasowy i praca',
    who: 'Wniosek składał cudzoziemiec do wojewody; pracodawca zatrudnia zgodnie z decyzją',
    where: 'Decyzja wojewody + karta pobytu',
    fee: 'Opłaty pobytowe (skarbowa i za kartę), nie 200/400/800 zł',
    timing: 'Praca od razu, jeśli pracodawca i warunki zgadzają się z decyzją',
    duration: 'Do końca ważności zezwolenia (data na karcie/decyzji)',
    documents: ['Paszport', 'Karta pobytu', 'Decyzja (pracodawca, stanowisko, warunki)'],
    steps: ['Porównaj pracodawcę i warunki z decyzją', 'Zmiana pracodawcy lub warunków: oceń, czy potrzebna zmiana zezwolenia albo nowy wniosek'],
    deadlines: [],
    sources: ['ustawa-cudzoziemcy', 'ustawa-oplata-skarbowa'],
  },
  exempt: {
    key: 'exempt',
    title: 'Zwolnienie z obowiązku zezwolenia (status pobytowy)',
    short: 'Zwolnienie ustawowe',
    who: 'Pracodawca dokumentuje zwolnienie',
    where: 'Nie składa się wniosku o legalizację pracy',
    fee: 'Brak',
    timing: 'Od razu',
    duration: 'Dopóki trwa status i ważny jest dokument',
    documents: ['Paszport', 'Karta/decyzja potwierdzająca status', 'Kopia dokumentu w aktach'],
    steps: ['Sprawdź ważność karty (karta ma własny termin, nawet przy zezwoleniu bezterminowym)', 'Standardowe obowiązki kadrowe: umowa, ZUS, BHP, badania'],
    deadlines: [],
    sources: ['ustawa-praca', 'ustawa-cudzoziemcy'],
  },
  karta_polaka: {
    key: 'karta_polaka',
    title: 'Zwolnienie z zezwolenia na podstawie Karty Polaka',
    short: 'Karta Polaka',
    who: 'Pracodawca dokumentuje zwolnienie',
    where: 'Nie składa się wniosku o legalizację pracy',
    fee: 'Brak',
    timing: 'Od razu',
    duration: 'Dopóki Karta Polaka jest ważna',
    documents: ['Ważna Karta Polaka', 'Paszport', 'Osobny tytuł pobytowy (Karta Polaka nie jest wizą ani kartą pobytu)'],
    steps: ['Kartę Polaka i tytuł pobytowy sprawdzamy oddzielnie'],
    deadlines: [],
    sources: ['ustawa-karta-polaka', 'ustawa-praca', 'ustawa-cudzoziemcy'],
  },
}

/** Ogólne zasady pokazywane przy każdym wyniku (slajdy 1, 42). */
export const GOLDEN_RULES = [
  'Legalność POBYTU i legalność PRACY sprawdzamy oddzielnie.',
  'Dokument pobytowy nie zawsze daje prawo do pracy, a podstawa pracy nie zastępuje legalnego pobytu.',
  'Brak legalnego pobytu lub brak prawa do pracy = brak dopuszczenia do pracy.',
  'Po każdej zmianie statusu, dokumentu, projektu lub pracodawcy użytkownika: ponowna kontrola.',
]

/** Nowości po przygotowaniu prezentacji. Najnowsze na górze. */
export interface LegalUpdate {
  id: string
  date: string
  effective: string
  title: string
  source: SourceId
  summary: string[]
  /** Numery slajdów ściągi, których dotyczy zmiana. */
  slides: number[]
}

export const LEGAL_UPDATES: LegalUpdate[] = [
  {
    id: 'rozp-1072',
    date: '2026-08-07',
    effective: '2026-08-22',
    title: 'Gruzja, Kolumbia, Wenezuela: koniec pracy na zezwoleniu w ruchu bezwizowym',
    source: 'rozp-1072',
    summary: [
      'Od 22.08.2026 r. obywatele Wenezueli, Gruzji i Kolumbii przebywający w Polsce w ramach ruchu bezwizowego nie są uprawnieni do wykonywania pracy na podstawie zezwolenia na pracę w czasie tego pobytu (§ 1).',
      'Rozporządzenie nie znosi samego ruchu bezwizowego. Dotyczy tylko pracy na zezwoleniu w czasie pobytu bezwizowego: do pracy potrzebny jest inny tytuł pobytowy (np. wiza albo karta pobytu).',
      'Przepis przejściowy (§ 2): kto ma zezwolenie na pracę i zaczął pracę w ruchu bezwizowym przed 22.08.2026 r., może ją kontynuować na dotychczasowych zasadach do upływu okresu pobytu w ramach ruchu bezwizowego.',
      'Wydane na podstawie art. 3 ust. 4 ustawy z 20.03.2025 r. Ogłoszone 7.08.2026 r., w życie po 14 dniach (§ 3).',
    ],
    slides: [6, 23],
  },
]
