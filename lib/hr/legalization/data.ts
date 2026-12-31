import { APP_LOCALE } from '@/lib/country'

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
  date: '2026-12-14',
  note: 'Prezentacja biura (stan na 18.08.2026 r.) uzupełniona o rozporządzenie Dz.U. 2026 poz. 1072 (od 22.08.2026 r.) i tekst jednolity ustawy (Dz.U. 2026 poz. 1603, stan na 17.11.2026 r.): ruch bezwizowy tylko dla państw, które go mają, cel wizy, Karta Polaka, KRAZ, starosta, wynagrodzenie.',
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
  | 'ustawa-agencje'
  | 'rozp-wizy-ue'

export const SOURCES: Record<SourceId, string> = {
  'ustawa-praca':
    'Ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (tekst jednolity Dz.U. 2026 poz. 1603), w szczególności art. 3 ust. 3 (pobyt, przy którym można pracować na oświadczeniu/zezwoleniu) i art. 3 ust. 5 pkt 1 (Karta Polaka)',
  'ustawa-cudzoziemcy': 'Ustawa z 12.12.2013 r. o cudzoziemcach',
  'ustawa-ochrona': 'Ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP',
  'ustawa-ue':
    'Ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin',
  'ustawa-wygaszenie-ua':
    'Ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (…) (Dz.U. 2026 poz. 203)',
  'ustawa-karta-polaka': 'Ustawa z 7.09.2007 r. o Karcie Polaka',
  'ustawa-tymczasowi': 'Ustawa z 9.07.2003 r. o zatrudnianiu pracowników tymczasowych',
  'ustawa-delegowanie': 'Ustawa z 10.06.2016 r. o delegowaniu pracowników w ramach świadczenia usług',
  'ustawa-oplata-skarbowa': 'Ustawa z 16.11.2006 r. o opłacie skarbowej',
  'kodeks-pracy': 'Ustawa z 26.06.1974 r. – Kodeks pracy',
  'kodeks-schengen': 'Rozporządzenie (UE) 2016/399 – kodeks graniczny Schengen',
  'rozp-oswiadczenia':
    'Rozporządzenie MRPiPS z 21.11.2025 r. w sprawie państw objętych oświadczeniami (Dz.U. 2025 poz. 1617)',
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
  'ustawa-agencje':
    'Ustawa z 20.03.2025 r. o rynku pracy i służbach zatrudnienia (Dz.U. 2025 poz. 620) – agencje zatrudnienia, rejestr KRAZ',
  'rozp-wizy-ue':
    'Rozporządzenie (UE) 2018/1806 – wykaz państw, których obywatele są zwolnieni z obowiązku wizowego (załącznik II)',
}

// Państwa

export type CountryGroup = 'eu' | 'eea' | 'statement' | 'third'

export interface Country {
  code: string
  name: string
  group: CountryGroup
  /** Ruch bezwizowy w Schengen (90/180): true = tak, false = potrzebna wiza, undefined = sprawdź. */
  visaFree?: boolean
}

const EU =
  'AT Austria|BE Belgia|BG Bułgaria|HR Chorwacja|CY Cypr|CZ Czechy|DK Dania|EE Estonia|FI Finlandia|FR Francja|GR Grecja|ES Hiszpania|IE Irlandia|LT Litwa|LU Luksemburg|LV Łotwa|MT Malta|NL Niderlandy|DE Niemcy|PT Portugalia|RO Rumunia|SK Słowacja|SI Słowenia|SE Szwecja|HU Węgry|IT Włochy'
/** EOG poza UE i Szwajcaria: w praktyce jak UE (bez oświadczenia i zezwolenia). */
const EEA = 'NO Norwegia|IS Islandia|LI Liechtenstein|CH Szwajcaria'
/** Państwa objęte procedurą oświadczenia od 1.12.2025 r. (Dz.U. 2025 poz. 1617). */
const STATEMENT = 'AM Armenia|BY Białoruś|MD Mołdawia|UA Ukraina'
/** Pozostałe państwa trzecie najczęściej spotykane w biurze. Każde inne → „Inne państwo spoza UE”. */
const THIRD =
  'GE Gruzja|RU Rosja|CO Kolumbia|VE Wenezuela|IN Indie|NP Nepal|PH Filipiny|UZ Uzbekistan|KZ Kazachstan|KG Kirgistan|TJ Tadżykistan|TM Turkmenistan|AZ Azerbejdżan|TR Turcja|VN Wietnam|BD Bangladesz|LK Sri Lanka|PK Pakistan|ID Indonezja|CN Chiny|GB Wielka Brytania|US Stany Zjednoczone|XX Inne państwo spoza UE'

const parse = (s: string, group: CountryGroup): Country[] =>
  s.split('|').map(x => ({ code: x.slice(0, 2), name: x.slice(3), group }))

/**
 * Państwa z listy, których obywatele korzystają z ruchu bezwizowego w Schengen (rozp. 2018/1806, zał. II).
 * Ukraina, Mołdawia, Gruzja: tylko z paszportem biometrycznym. Armenia, Białoruś, Rosja, Indie i in.
 * potrzebują wizy. „Inne państwo” (XX) – trzeba sprawdzić.
 */
export const VISA_FREE_COUNTRIES = ['UA', 'MD', 'GE', 'CO', 'VE', 'GB', 'US']

export const COUNTRIES: Country[] = [
  ...parse(EU, 'eu'),
  ...parse(EEA, 'eea'),
  ...parse(STATEMENT, 'statement'),
  ...parse(THIRD, 'third'),
].map(c =>
  c.group === 'eu' || c.group === 'eea' || c.code === 'XX'
    ? c
    : { ...c, visaFree: VISA_FREE_COUNTRIES.includes(c.code) },
)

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

const zl = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: n % 1 ? 2 : 0 }) + ' zł'

/** Obowiązkowe minimum wynagrodzenia cudzoziemca – pokazywane przy każdym wyniku z prawem do pracy. */
export const WAGE_RULES = [
  `Umowa o pracę: co najmniej płaca minimalna ${zl(MIN_WAGE_2026.monthly)} brutto miesięcznie (2026 r.); przy niepełnym etacie proporcjonalnie.`,
  `Umowa zlecenia / o świadczenie usług: co najmniej ${zl(MIN_WAGE_2026.hourly)} brutto za każdą godzinę (2026 r.).`,
  'Oświadczenie i zezwolenie na pracę: płacisz co najmniej kwotę wpisaną w oświadczeniu/zezwoleniu (to minimum, nie stawka „orientacyjna”). Gdy płaca minimalna wzrośnie, wynagrodzenie trzeba podnieść bez nowego wniosku.',
  'Wynagrodzenie nie może być niższe niż pracowników na porównywalnym stanowisku tylko z powodu obywatelstwa.',
  'Zwiększenie wymiaru etatu = proporcjonalnie wyższe wynagrodzenie. Obniżenie wynagrodzenia albo wymiaru wymaga nowego oświadczenia/zezwolenia (Ukraina: ponownego powiadomienia w 7 dni).',
  'Niebieska Karta UE i pobyt czasowy i praca: wynagrodzenie nie niższe niż w decyzji wojewody (przy Niebieskiej Karcie także ustawowy próg z ustawy o cudzoziemcach).',
  'Niewypłacone wynagrodzenie pracodawca musi zapłacić za cały okres pracy, także przy pracy nielegalnej.',
]

/** Rozliczenie ze starostą (PUP): oświadczenia i zezwolenia sezonowe. */
export const STAROSTA_RULES = [
  'Właściwy starosta (powiatowy urząd pracy): według siedziby albo miejsca stałego pobytu podmiotu powierzającego pracę.',
  `Opłata: ${FEES.statement} zł za oświadczenie, ${FEES.seasonal} zł za wniosek o pracę sezonową, płatna na rachunek właściwego PUP przed złożeniem wniosku przez praca.gov.pl. Co do zasady nie podlega zwrotowi.`,
  'Przed dopuszczeniem do pracy: kopia umowy w języku polskim do starosty (praca.gov.pl albo eUmowy). Praca sezonowa: w ciągu 7 dni od rozpoczęcia.',
  'Podjęcie pracy: informacja do starosty w ciągu 7 dni od dnia rozpoczęcia pracy.',
  'Niepodjęcie pracy: informacja w ciągu 14 dni od dnia rozpoczęcia wskazanego w ewidencji.',
  'Zakończenie pracy przed terminem z oświadczenia: zgłoś staroście (wpis wygasa). Nowa praca = nowe oświadczenie.',
  'Kopię oświadczenia daj cudzoziemcowi; dokumenty przechowuj na kontrolę starosty, PIP i Straży Granicznej.',
]

/** Agencja pracy tymczasowej: KRAZ i dodatkowe obowiązki przy cudzoziemcach. */
export const AGENCY_RULES = [
  'Pracę tymczasową cudzoziemcom może powierzać tylko agencja pracy tymczasowej z wpisem do rejestru KRAZ (prowadzi marszałek województwa; sprawdź numer w wyszukiwarce KRAZ na praca.gov.pl). Wpis kosztuje 1000 zł, każda zmiana wpisu też.',
  'Od 1.06.2025 r. agencja może legalizować pracę cudzoziemców na oświadczeniu lub zezwoleniu dopiero po 2 latach od wpisu do KRAZ (wyjątek przejściowy: agencje, które już zatrudniały cudzoziemców i złożyły wniosek do KRAZ do 31.08.2025 r.).',
  'Oświadczenie/zezwolenie i umowa muszą wskazywać rzeczywistego pracodawcę użytkownika i miejsce pracy; zmiana użytkownika = ponowna kontrola legalizacji.',
  'Agencja jako pracodawca rozlicza się ze starostą (oświadczenia, opłaty, informacje 7/14 dni) albo z wojewodą (zezwolenia) tak jak zwykły pracodawca.',
  'Pracownik tymczasowy maks. 18 miesięcy u jednego pracodawcy użytkownika w okresie 36 miesięcy.',
  'Coroczna informacja o działalności agencji do marszałka województwa (do 31 stycznia za rok poprzedni).',
  'Firma bez KRAZ, która „wypożycza” cudzoziemców innej firmie (pozorny outsourcing), ryzykuje odmowę wpisu oświadczenia/zezwolenia i kary.',
]

/** Ruch bezwizowy / wiza C: maks. 90 dni w każdym ruchomym okresie 180 dni. */
export const SCHENGEN_SHORT_STAY = { maxDays: 90, windowDays: 180 }

// Tytuł pobytowy (sytuacja cudzoziemca)

/**
 * Jak tytuł pobytowy wpływa na prawo do pracy:
 *  free   – dostęp do rynku pracy bez zezwolenia (na zasadach ustawy)
 *  own    – sam dokument obejmuje pracę (np. pobyt czasowy i praca: u wskazanego pracodawcy i na warunkach decyzji)
 *  basis  – legalizuje tylko pobyt, praca wymaga osobnej podstawy (oświadczenie, zezwolenie…)
 *  check  – zależy od konkretnej decyzji/statusu: sprawdzić dokument, w razie braku dostępu jak „basis”
 *  abroad – osoba jest jeszcze w swoim kraju: proponujemy drogę sprowadzenia (podstawa pracy → wiza/wjazd)
 *  nowork – pobyt legalny, ale przy nim praca jest niemożliwa (np. wiza turystyczna), także z Kartą Polaka
 *  none   – brak legalnego pobytu: nie dopuszczamy do pracy
 */
export type StayAccess = 'free' | 'own' | 'basis' | 'check' | 'abroad' | 'nowork' | 'none'

export interface StayType {
  key: string
  label: string
  /** Tylko dla tych grup / państw (puste = wszystkie spoza UE/EOG). */
  onlyCountries?: string[]
  /** Tylko dla państw z ruchem bezwizowym (i „Inne państwo”). */
  visaFreeOnly?: boolean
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
    key: 'abroad',
    label: 'Jest jeszcze w swoim kraju – ma paszport (biometryczny), chcemy go sprowadzić do pracy',
    access: 'abroad',
    points: [
      'Paszport nie wyklucza zatrudnienia: pracodawca najpierw uzyskuje w Polsce podstawę pracy (oświadczenie albo zezwolenie), a cudzoziemiec na jej podstawie dostaje wizę w celu pracy albo wjeżdża bez wizy, jeśli jego państwo ma ruch bezwizowy.',
      'Do wniosku wystarczy skan wszystkich zapisanych stron paszportu.',
      'Po przyjeździe sprawdź stempel wjazdu i wizę, podpisz umowę i dopełnij zgłoszeń przed dopuszczeniem do pracy.',
    ],
    sources: ['ustawa-praca', 'ustawa-cudzoziemcy', 'kodeks-schengen'],
  },
  {
    key: 'visa_free',
    label: 'Jest w Polsce na paszporcie biometrycznym (ruch bezwizowy, 90/180)',
    visaFreeOnly: true,
    access: 'basis',
    points: [
      'Maks. 90 dni w ruchomym okresie 180 dni. Dzień wjazdu i dzień wyjazdu liczą się jako dni pobytu, a kilkudniowy wyjazd nie resetuje limitu.',
      'Pobyt jest legalny, a pracę można powierzyć na oświadczeniu albo zezwoleniu na pracę (art. 3 ust. 3 pkt 6 ustawy). Sam paszport nie legalizuje pracy.',
      'Sprawdź stempel wjazdu w paszporcie i policz dni (kalkulator 90/180).',
      'Ruch bezwizowy mają m.in. Ukraina, Mołdawia, Gruzja (paszport biometryczny), Kolumbia, Wenezuela, USA, Wielka Brytania. Armenia, Białoruś, Rosja, Indie, Uzbekistan i in. potrzebują wizy.',
    ],
    sources: ['kodeks-schengen', 'rozp-wizy-ue', 'ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'visa_c',
    label: 'Wiza Schengen (C) wydana przez Polskę – w celu pracy albo innym niż turystyka i odwiedziny',
    access: 'basis',
    points: [
      'Pobyt krótkoterminowy, typowo 90 dni w każdym okresie 180 dni.',
      'Sprawdź cel wizy (kod w polu „Uwagi” na naklejce wizowej). Pracować można tylko przy wizie wydanej w celu z art. 60 ust. 1 pkt 3–10, 12–13b, 17–21 lub 23–24b ustawy o cudzoziemcach, np. 05/05a/06 – praca.',
      'Wiza C nie legalizuje pracy: nadal potrzebne oświadczenie albo zezwolenie na pracę (także przy Karcie Polaka – wg szkolenia biura).',
      'Wiza turystyczna (01) albo w celu odwiedzin (02) nie pozwala na pracę – wybierz wtedy „Wiza turystyczna / w celu odwiedzin”.',
    ],
    sources: ['kodeks-schengen', 'ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'visa_d',
    label: 'Wiza krajowa (D)',
    access: 'basis',
    points: [
      'Wiza legalizuje pobyt na okres i w celu w niej wskazanym (kod celu w polu „Uwagi”).',
      'Wiza w celu pracy jest wydawana na podstawie wpisu oświadczenia, zezwolenia na pracę albo zaświadczenia o pracy sezonowej i obowiązuje na okres z tych dokumentów.',
      'Praca wymaga odrębnej podstawy (oświadczenie, zezwolenie), także przy Karcie Polaka (wg szkolenia biura). Wiza turystyczna lub w celu odwiedzin nie pozwala na pracę.',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'visa_tourist',
    label: 'Wiza turystyczna albo w celu odwiedzin rodziny/przyjaciół (cel 01 lub 02)',
    access: 'nowork',
    points: [
      'Pobyt jest legalny, ale przy tej wizie nie można pracować: ani na oświadczeniu, ani na zezwoleniu, ani z Kartą Polaka (art. 3 ust. 3 pkt 1 ustawy nie obejmuje tych celów).',
      'Żeby pracować, cudzoziemiec potrzebuje innej podstawy pobytu, np. wizy w celu pracy wydanej na podstawie wpisu oświadczenia/zezwolenia albo zezwolenia na pobyt czasowy.',
      'Wiza C wydana przez inne państwo Schengen: przed zatrudnieniem potwierdź w urzędzie wojewódzkim, czy pozwala na pracę w Polsce.',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'pending',
    label: 'Czeka na decyzję: złożony wniosek o pobyt (stempel w paszporcie / potwierdzenie z MOS)',
    access: 'check',
    points: [
      'Wniosek o pobyt czasowy złożony w terminie, w czasie legalnego pobytu: pobyt jest legalny do decyzji wojewody właściwego (art. 108 ustawy o cudzoziemcach).',
      'Praca w tym czasie: na oświadczeniu albo zezwoleniu na pracę (art. 3 ust. 3 pkt 2 ustawy) albo – gdy wniosek dotyczy pobytu czasowego i pracy – u tego samego pracodawcy na warunkach, na których pracował legalnie przed wnioskiem. Sprawdź warunki i zachowaj potwierdzenie złożenia wniosku.',
      'Wpisz w kartotece datę złożenia wniosku i pilnuj decyzji: odmowa = koniec legalnego pobytu po uprawomocnieniu.',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
  {
    key: 'single_permit',
    label: 'Karta pobytu: pobyt czasowy i praca',
    access: 'own',
    points: [
      'Jednolite zezwolenie pobytowo-pracownicze; wniosek składa cudzoziemiec do wojewody właściwego dla miejsca jego pobytu.',
      'Praca na warunkach i u podmiotu wskazanego w decyzji wojewody (w tym wynagrodzenie nie niższe niż w decyzji).',
      'Zmiana pracodawcy lub warunków wymaga oceny, czy potrzebna jest zmiana zezwolenia albo nowy wniosek.',
      'Opłata skarbowa i opłata za kartę wynikają z przepisów pobytowych (to nie są opłaty 200/400/800 zł za zezwolenie na pracę).',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-oplata-skarbowa'],
  },
  {
    key: 'blue_card',
    label: 'Niebieska Karta UE',
    access: 'own',
    points: [
      'Pobyt czasowy w celu pracy w zawodzie wymagającym wysokich kwalifikacji, na podstawie decyzji wojewody właściwego dla miejsca pobytu cudzoziemca.',
      'Praca na warunkach z decyzji wojewody (pracodawca, stanowisko, wynagrodzenie nie niższe niż ustawowy próg); każdą zmianę pracy oceniamy osobno.',
    ],
    sources: ['ustawa-cudzoziemcy'],
  },
  {
    key: 'temp_other',
    label: 'Karta pobytu: pobyt czasowy w innym celu (np. rodzina, studia)',
    access: 'check',
    points: [
      'Sprawdź w decyzji wojewody właściwego, czy tytuł pozwala na pracę bez zezwolenia.',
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
    points: [
      'Nie zakładaj, że wszystkie statusy działają identycznie: sprawdź dokument i przepis o dostępie do rynku pracy.',
    ],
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
    points: [
      'Brak legalnego pobytu = brak dopuszczenia do pracy, niezależnie od podstawy pracy.',
      'Wybierz tę opcję tylko, gdy osoba naprawdę nie ma żadnego tytułu (np. przekroczone 90/180, wygasła wiza lub karta). Gdy ma paszport i wjechała legalnie, wybierz ruch bezwizowy albo wizę; gdy jest jeszcze za granicą – „Jest jeszcze w swoim kraju”.',
      'Jak zatrudnić zgodnie z prawem: zobacz karty „jest już w Polsce lub w strefie Schengen” i „jest jeszcze w swoim kraju – sprowadzenie do Polski”.',
    ],
    sources: ['ustawa-cudzoziemcy', 'ustawa-praca'],
  },
]

export const stayByKey = (key: string | null | undefined) => STAY_TYPES.find(s => s.key === key) ?? null

// Rodzaj pracy

export const WORK_KINDS = [
  { key: 'standard', label: 'Zwykła praca u polskiego pracodawcy' },
  { key: 'agency', label: 'Praca tymczasowa przez agencję pracy' },
  { key: 'seasonal', label: 'Praca sezonowa (rolnictwo, ogrodnictwo, turystyka…)' },
  { key: 'function', label: 'Funkcja w zarządzie, prowadzenie spraw spółki, prokura' },
  { key: 'posting', label: 'Delegowanie przez firmę zagraniczną' },
] as const
export type WorkKind = (typeof WORK_KINDS)[number]['key']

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
    documents: [
      'Ważny dowód osobisty albo paszport',
      'Dane do umowy, ZUS i podatków',
      'Kwalifikacje/uprawnienia, gdy zawód tego wymaga',
    ],
    steps: ['Umowa zgodna z polskim prawem', 'BHP i badania, gdy wynikają z rodzaju zatrudnienia'],
    deadlines: [],
    sources: ['ustawa-ue', 'kodeks-pracy'],
  },
  statement: {
    key: 'statement',
    title: 'Oświadczenie o powierzeniu pracy',
    short: 'Oświadczenie (do 24 mies.)',
    who: 'Składa pracodawca (podmiot powierzający pracę)',
    where:
      'Wyłącznie elektronicznie przez praca.gov.pl, z podpisem elektronicznym, do starosty (PUP) właściwego według siedziby albo miejsca stałego pobytu pracodawcy',
    fee: `${FEES.statement} zł za jedno oświadczenie dla jednego cudzoziemca, na rachunek właściwego PUP przed złożeniem`,
    timing: 'Sprawa bez postępowania wyjaśniającego: w praktyce ok. 7 dni; z postępowaniem wyjaśniającym do 30 dni',
    duration:
      'Praca maks. 24 miesiące w jednym oświadczeniu; początek pracy najpóźniej 6 miesięcy od złożenia. Kolejne oświadczenia bez obowiązku przerwy.',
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
      'Wcześniejsze zakończenie pracy: zgłoszenie do starosty (wpis wygasa); inne zdarzenia według katalogu ustawowego',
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
    duration:
      'Na okres pracy, dopóki trwa podstawa pobytu (ochrona czasowa do 4.03.2027 r. albo inny legalny pobyt w okresie przejściowym)',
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
    where:
      'Elektronicznie przez praca.gov.pl, do wojewody właściwego według siedziby albo miejsca stałego pobytu podmiotu powierzającego pracę',
    fee: `${FEES.permitUpTo3m} zł przy pracy do 3 miesięcy, ${FEES.permitOver3m} zł powyżej 3 miesięcy`,
    timing: 'Według toku postępowania u wojewody',
    duration: 'Na okres wskazany w decyzji wojewody',
    documents: [
      'Paszport cudzoziemca',
      'Załączniki według ustawy i rozporządzenia w sprawie dokumentów',
      'Dane o warunkach pracy',
    ],
    steps: [
      'Po decyzji wojewody: umowa zgodna z warunkami zezwolenia, wynagrodzenie nie niższe niż w zezwoleniu',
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
    where: 'Elektronicznie przez praca.gov.pl, do wojewody właściwego według siedziby spółki',
    fee: `${FEES.permitUpTo3m} zł do 3 miesięcy, ${FEES.permitOver3m} zł powyżej 3 miesięcy`,
    timing: 'Według toku postępowania u wojewody',
    duration: 'Na okres wskazany w decyzji',
    documents: [
      'Paszport',
      'Dokumenty podmiotu',
      'Dokument potwierdzający funkcję/umocowanie',
      'Pozostałe załączniki wymagane przepisami',
    ],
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
    where: 'Elektronicznie przez praca.gov.pl, do wojewody właściwego według miejsca wykonywania pracy w Polsce',
    fee: `${FEES.posting} zł`,
    timing: 'Według toku postępowania u wojewody',
    duration: 'Na okres wskazany w decyzji',
    documents: [
      'Dokumenty podmiotu zagranicznego',
      'Podstawa zatrudnienia i delegowania',
      'Warunki wykonywania pracy w Polsce',
      'Dokumenty cudzoziemca',
    ],
    steps: [
      'Ustal rzeczywisty model delegowania i relacje między podmiotami',
      'Sprawdź obowiązki z przepisów o delegowaniu pracowników, jeżeli mają zastosowanie',
    ],
    deadlines: [],
    sources: ['ustawa-praca', 'rozp-dokumenty', 'rozp-oplaty', 'ustawa-delegowanie'],
  },
  permit_seasonal: {
    key: 'permit_seasonal',
    title: 'Zezwolenie na pracę sezonową',
    short: 'Zezwolenie sezonowe',
    who: 'Składa pracodawca',
    where: 'Wniosek elektroniczny do starosty (PUP) właściwego według siedziby albo miejsca stałego pobytu pracodawcy',
    fee: `${FEES.seasonal} zł za wniosek, na rachunek właściwego PUP`,
    timing: 'Według toku postępowania w PUP',
    duration: 'Na sezon wskazany w zezwoleniu',
    documents: ['Paszport cudzoziemca', 'Dane o pracy w działalności z rozporządzenia sezonowego'],
    steps: [
      'Tylko działalności z aktualnego rozporządzenia sezonowego',
      'Nie zastępujemy pracy sezonowej oświadczeniem',
      'Legalny pobyt musi istnieć równolegle',
    ],
    deadlines: [],
    sources: ['ustawa-praca', 'rozp-oplaty', 'rozp-sezonowe'],
  },
  single_permit: {
    key: 'single_permit',
    title: 'Praca na podstawie zezwolenia na pobyt czasowy i pracę',
    short: 'Pobyt czasowy i praca',
    who: 'Wniosek składał cudzoziemiec do wojewody; pracodawca zatrudnia zgodnie z decyzją',
    where: 'Decyzja wojewody właściwego dla miejsca pobytu cudzoziemca + karta pobytu',
    fee: 'Opłaty pobytowe (skarbowa i za kartę), nie 200/400/800 zł',
    timing: 'Praca od razu, jeśli pracodawca i warunki zgadzają się z decyzją',
    duration: 'Do końca ważności zezwolenia (data na karcie/decyzji)',
    documents: ['Paszport', 'Karta pobytu', 'Decyzja wojewody (pracodawca, stanowisko, wynagrodzenie, warunki)'],
    steps: [
      'Porównaj pracodawcę, stanowisko i wynagrodzenie z decyzją wojewody',
      'Zmiana pracodawcy lub warunków: oceń, czy potrzebna zmiana zezwolenia albo nowy wniosek',
    ],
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
    steps: [
      'Sprawdź ważność karty (karta ma własny termin, nawet przy zezwoleniu bezterminowym)',
      'Standardowe obowiązki kadrowe: umowa, ZUS, BHP, badania',
    ],
    deadlines: [],
    sources: ['ustawa-praca', 'ustawa-cudzoziemcy'],
  },
  karta_polaka: {
    key: 'karta_polaka',
    title: 'Karta Polaka: możliwe zwolnienie z ustawy (do potwierdzenia w urzędzie)',
    short: 'Karta Polaka',
    who: 'Pracodawca dokumentuje zwolnienie',
    where: 'Nie składa się oświadczenia ani wniosku o zezwolenie, jeśli warunki są spełnione',
    fee: 'Brak',
    timing: 'Od razu, jeśli pobyt pozwala na pracę',
    duration: 'Dopóki Karta Polaka jest ważna i trwa właściwy tytuł pobytowy',
    documents: [
      'Ważna Karta Polaka',
      'Paszport',
      'Osobny tytuł pobytowy (Karta Polaka nie jest wizą ani kartą pobytu i sama nie daje prawa pobytu)',
    ],
    steps: [
      'Według szkolenia biura: Karta Polaka nie daje prawa do wykonywania pracy – w praktyce składamy oświadczenie albo zezwolenie (zalecana droga wyżej).',
      'Karta Polaka sama nie daje prawa do pracy. Zwalnia z oświadczenia/zezwolenia tylko osobę, która przebywa legalnie na podstawie z art. 3 ust. 3 ustawy (art. 3 ust. 5 pkt 1).',
      'Taka podstawa to m.in.: wiza D lub C wydana w celu innym niż turystyka i odwiedziny (np. wiza „Karta Polaka” albo w celu pracy), pobyt czasowy, stempel po złożeniu wniosku o pobyt, ruch bezwizowy.',
      'Wiza turystyczna (01) lub w celu odwiedzin (02): praca niemożliwa także z Kartą Polaka. Wtedy potrzebna najpierw inna podstawa pobytu (np. wiza krajowa wydawana posiadaczom Karty Polaka).',
      'Kartę Polaka, cel wizy i tytuł pobytowy sprawdzamy oddzielnie i kopiujemy do akt',
    ],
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
