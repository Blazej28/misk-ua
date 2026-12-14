/**
 * Ściąga „Legalizacja cudzoziemców — pobyt i praca” (prezentacja biura, stan prawny 18.08.2026 r.),
 * przepisana slajd po slajdzie. Treść jest danymi: przy zmianie przepisów popraw tekst tutaj,
 * a nowości (np. rozporządzenia ogłoszone po przygotowaniu prezentacji) dopisz w data.ts → LEGAL_UPDATES.
 */
export type CheatTopic = 'basics' | 'statement' | 'countries' | 'permits' | 'stay' | 'control'

export interface CheatSlide {
  slide: number
  topic: CheatTopic
  title: string
  subtitle: string | null
  columns: { heading: string; items: string[] }[]
  basis: string | null
}

export const CHEAT_TOPICS: Record<CheatTopic, string> = {
  basics: 'Podstawy, Schengen, UE',
  statement: 'Oświadczenie',
  countries: 'Narodowości',
  permits: 'Zezwolenia na pracę',
  stay: 'Rodzaje pobytu',
  control: 'Opłaty, stawki, kontrola',
}

export const CHEATSHEET: CheatSlide[] = [
  {
    slide: 1,
    topic: 'basics',
    title: 'LEGALIZACJA CUDZOZIEMCÓW — POBYT I PRACA',
    subtitle: 'Kompletny materiał operacyjny dla agencji pracy • stan prawny: 18 sierpnia 2026 r.',
    columns: [
      {
        heading: 'CO OBEJMUJE',
        items: [
          '3 grupy operacyjne',
          'narodowości i dokumenty',
          'oświadczenia i zezwolenia',
          'Ukraina: ochrona czasowa, powiadomienie, UKR, CUKR',
          'karty/statusy pobytowe',
          'granica, paszport biometryczny i 90/180',
          'praca tymczasowa',
          'terminy, opłaty i obowiązki informacyjne',
        ],
      },
      {
        heading: 'ZASADA',
        items: [
          'legalność POBYTU i legalność PRACY sprawdzamy oddzielnie',
          'dokument pobytowy nie zawsze daje prawo do pracy',
          'podstawa prawa do pracy nie zastępuje legalnego pobytu',
          'CRM powinien blokować dopuszczenie do pracy bez kompletu dokumentów',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203)',
  },
  {
    slide: 2,
    topic: 'basics',
    title: 'Trzy grupy — praktyczny podział dla agencji',
    subtitle: 'Podział operacyjny, nie ustawowa klasyfikacja.',
    columns: [
      {
        heading: 'I — UE / EOG / SZWAJCARIA',
        items: [
          'UE: 27 państw',
          'EOG poza UE: Norwegia, Islandia, Liechtenstein',
          'Szwajcaria',
          'co do zasady bez zezwolenia i bez oświadczenia',
        ],
      },
      {
        heading: 'II — OŚWIADCZENIE',
        items: ['Armenia', 'Białoruś', 'Mołdawia', 'Ukraina', 'do 24 miesięcy, jeśli spełnione warunki'],
      },
      {
        heading: 'III — INNE PAŃSTWA TRZECIE',
        items: [
          'np. Indie, Nepal, Filipiny, Uzbekistan, Kazachstan',
          'co do zasady zezwolenie, jeżeli brak ustawowego zwolnienia',
          'osobno praca sezonowa i delegowanie',
        ],
      },
    ],
    basis:
      'ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617)',
  },
  {
    slide: 3,
    topic: 'basics',
    title: 'Schengen — czego dotyczy, a czego nie',
    subtitle: 'Nie wolno utożsamiać Schengen ze swobodnym dostępem do polskiego rynku pracy.',
    columns: [
      {
        heading: 'SCHENGEN',
        items: [
          'dotyczy przede wszystkim przekraczania granic i pobytu krótkoterminowego',
          'dla obywatela państwa trzeciego typowo 90 dni w każdym okresie 180 dni',
          'wiza C/ruch bezwizowy same w sobie nie legalizują pracy',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'obywatel UE pracuje bez zezwolenia z racji prawa UE, nie z racji Schengen',
          'obywatel państwa trzeciego potrzebuje właściwej podstawy pracy lub zwolnienia',
          'karta pobytu innego państwa Schengen nie daje sama prawa do pracy w Polsce',
        ],
      },
    ],
    basis:
      'rozporządzenie (UE) 2016/399 – kodeks graniczny Schengen; ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin; ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 4,
    topic: 'basics',
    title: 'UE — państwa i procedura zatrudnienia',
    subtitle:
      'Austria, Belgia, Bułgaria, Chorwacja, Cypr, Czechy, Dania, Estonia, Finlandia, Francja, Grecja, Hiszpania, Irlandia, Litwa, Luksemburg, Łotwa, Malta, Niderlandy, Niemcy, Polska, Portugalia, Rumunia, Słowacja, Słowenia, Szwecja, Węgry, Włochy.',
    columns: [
      {
        heading: 'DOKUMENTY',
        items: [
          'ważny dowód osobisty albo paszport',
          'dane do umowy, ZUS i podatków',
          'kwalifikacje/uprawnienia, gdy zawód tego wymaga',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'bez zezwolenia na pracę',
          'bez oświadczenia',
          'umowa zgodna z polskim prawem',
          'BHP i badania, gdy wynikają z rodzaju zatrudnienia',
        ],
      },
      {
        heading: 'POBYT',
        items: [
          'do 3 miesięcy — zasady swobodnego przepływu',
          'powyżej 3 miesięcy — rejestracja pobytu, gdy spełnione są przesłanki',
          'nie mylić z zezwoleniem rezydenta długoterminowego UE dla obywateli państw trzecich',
        ],
      },
    ],
    basis:
      'ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin; ustawa z 26.06.1974 r. – Kodeks pracy',
  },
  {
    slide: 5,
    topic: 'basics',
    title: 'EOG poza UE i Szwajcaria',
    subtitle: 'Norwegia • Islandia • Liechtenstein • Szwajcaria.',
    columns: [
      {
        heading: 'DOKUMENTY',
        items: ['ważny dokument tożsamości/paszport', 'dane kadrowe', 'kwalifikacje, jeśli wymagane'],
      },
      {
        heading: 'PRACA',
        items: ['bez oświadczenia', 'bez zezwolenia na pracę', 'standardowe obowiązki pracodawcy'],
      },
      {
        heading: 'POBYT',
        items: [
          'formalności według reżimu swobodnego przepływu',
          'przy dłuższym pobycie — właściwa rejestracja',
          'nie stosujemy procedury oświadczeniowej',
        ],
      },
    ],
    basis:
      'ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin; ustawa z 26.06.1974 r. – Kodeks pracy',
  },
  {
    slide: 6,
    topic: 'basics',
    title: 'Paszport biometryczny i 90/180',
    subtitle: 'Dotyczy obywateli państw trzecich korzystających z ruchu bezwizowego, np. Mołdawii lub Gruzji.',
    columns: [
      {
        heading: 'JAK LICZYĆ',
        items: [
          'maks. 90 dni w ruchomym okresie 180 dni',
          'dzień wjazdu i dzień wyjazdu są liczone jako dni pobytu',
          'wyjazd na kilka dni nie resetuje limitu',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'ruch bezwizowy legalizuje pobyt krótkoterminowy, nie pracę',
          'praca wymaga odrębnej podstawy: oświadczenia, zezwolenia, powiadomienia albo zwolnienia',
          'ruch bezwizowy mają m.in. Ukraina, Mołdawia, Gruzja (paszport biometryczny), Kolumbia, Wenezuela, USA, Wielka Brytania; Armenia, Białoruś, Rosja, Indie, Uzbekistan potrzebują wizy',
        ],
      },
      {
        heading: 'GRANICA',
        items: [
          'ważny dokument podróży',
          'spełnienie warunków wjazdu',
          'po każdej zmianie statusu/dokumentu agencja ponownie weryfikuje pobyt',
        ],
      },
    ],
    basis:
      'rozporządzenie (UE) 2016/399 – kodeks graniczny Schengen; ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 7,
    topic: 'statement',
    title: 'Oświadczenie — kto może skorzystać',
    subtitle: 'Aktualny katalog od 1 grudnia 2025 r.',
    columns: [
      {
        heading: '4 PAŃSTWA',
        items: ['Armenia', 'Białoruś', 'Mołdawia', 'Ukraina'],
      },
      {
        heading: 'WARUNKI',
        items: [
          'praca nie może być pracą sezonową objętą odrębną procedurą',
          'okres pracy w oświadczeniu maks. 24 miesiące',
          'dzień rozpoczęcia pracy nie później niż 6 miesięcy od złożenia oświadczenia',
          'główne miejsce wykonywania pracy w Polsce',
          'wynagrodzenie nie niższe niż dla porównywalnej pracy',
        ],
      },
      {
        heading: 'WYŁĄCZENIA',
        items: [
          'oświadczenie nie służy m.in. do legalizacji określonych funkcji zarządczych/prokury wskazanych ustawą',
          'Rosja i Gruzja nie są w aktualnym katalogu nowych oświadczeń',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617)',
  },
  {
    slide: 8,
    topic: 'statement',
    title: 'Oświadczenie — dokumenty',
    subtitle: 'Co pracodawca przygotowuje do wpisu do ewidencji.',
    columns: [
      {
        heading: 'ZAŁĄCZNIKI',
        items: [
          'dowód opłaty 400 zł',
          'oświadczenie o niekaralności',
          'dokument tożsamości pracodawcy — gdy wymagany',
          'skany wymaganych stron ważnego dokumentu podróży cudzoziemca',
          'pozostałe dokumenty wymagane ustawą i rozporządzeniem',
        ],
      },
      {
        heading: 'DANE ZATRUDNIENIA',
        items: [
          'stanowisko/rodzaj pracy',
          'miejsce pracy',
          'rodzaj umowy',
          'wymiar czasu pracy/liczba godzin',
          'wynagrodzenie',
          'okres wykonywania pracy',
        ],
      },
      {
        heading: 'FORMA',
        items: [
          'wyłącznie elektronicznie przez praca.gov.pl',
          'właściwy starosta/PUP według zasad ustawowych',
          'wniosek podpisany właściwym podpisem elektronicznym',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 9,
    topic: 'statement',
    title: 'Oświadczenie — opłata, termin i ważność',
    subtitle: 'Konkretne parametry procedury.',
    columns: [
      {
        heading: 'OPŁATA',
        items: ['400 zł za jedno oświadczenie dotyczące jednego cudzoziemca'],
      },
      {
        heading: 'ROZPOZNANIE',
        items: [
          'sprawa niewymagająca postępowania wyjaśniającego — ustawowy termin krótkiego rozpoznania; w praktyce urzędy wskazują 7 dni',
          'przy postępowaniu wyjaśniającym — do 30 dni',
          'braki lub szczególne okoliczności mogą wydłużyć sprawę',
        ],
      },
      {
        heading: 'OKRES',
        items: [
          'praca maksymalnie 24 miesiące w jednym oświadczeniu',
          'możliwe kolejne oświadczenia bez dawnego obowiązku zachowania przerwy',
          'pracę można rozpocząć po wpisie i przy legalnym pobycie',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 10,
    topic: 'statement',
    title: 'Oświadczenie — po wpisie',
    subtitle: 'Samo uzyskanie wpisu nie kończy obowiązków pracodawcy.',
    columns: [
      {
        heading: 'UMOWA',
        items: [
          'pisemna umowa przed dopuszczeniem do pracy',
          'warunki zgodne z oświadczeniem, z uwzględnieniem ustawowych wyjątków',
          'jeżeli cudzoziemiec nie zna polskiego — treść umowy w wersji dla niego zrozumiałej',
        ],
      },
      {
        heading: 'KOPIA UMOWY',
        items: [
          'przed powierzeniem pracy przekazać organowi kopię umowy w języku polskim, gdy obowiązek wynika z ustawy',
          'realizacja elektroniczna przez praca.gov.pl',
        ],
      },
      {
        heading: 'DOKUMENTACJA',
        items: [
          'przechowywać kopię dokumentu pobytowego przez okres pracy',
          'ZUS, podatki, BHP i badania według rodzaju umowy',
          'monitorować daty pobytu i podstawy pracy',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026), w szczególności art. 19–20; ustawa z 26.06.1974 r. – Kodeks pracy',
  },
  {
    slide: 11,
    topic: 'statement',
    title: 'Oświadczenie — terminy informacyjne',
    subtitle: 'CRM powinien generować automatyczne alerty.',
    columns: [
      {
        heading: 'PODJĘCIE PRACY',
        items: ['informacja do PUP: 7 dni od rozpoczęcia pracy'],
      },
      {
        heading: 'NIEPODJĘCIE',
        items: ['informacja: 14 dni od dnia rozpoczęcia pracy określonego w oświadczeniu'],
      },
      {
        heading: 'ZMIANY / KONIEC',
        items: [
          'wcześniejsze zakończenie i inne zdarzenia — zawiadomienie zgodnie z katalogiem ustawowym',
          'każdą zmianę warunków porównać z ustawowymi wyjątkami od obowiązku nowego oświadczenia',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 12,
    topic: 'statement',
    title: 'Zmiany bez nowego oświadczenia — przykłady',
    subtitle: 'Katalog trzeba zawsze odnieść do konkretnego stanu faktycznego.',
    columns: [
      {
        heading: 'PRZYKŁADY',
        items: [
          'zmiana siedziby/nazwy/formy prawnej podmiotu',
          'przejście zakładu pracy lub części na innego pracodawcę',
          'zwiększenie wymiaru czasu pracy/liczby godzin do granic przewidzianych ustawą',
          'zmiana nazwy stanowiska bez zmiany zakresu obowiązków',
        ],
      },
      {
        heading: 'NOWOŚĆ OD 8.07.2026',
        items: [
          'zawarcie umowy o pracę zamiast umowy cywilnoprawnej nie wymaga nowego zezwolenia/oświadczenia w sytuacji wskazanej ustawą',
          'analogicznie przy stwierdzeniu istnienia stosunku pracy w decyzji PIP przewidzianej ustawą',
        ],
      },
      {
        heading: 'UWAGA',
        items: ['zmiana pracodawcy użytkownika/projektu w pracy tymczasowej wymaga osobnej analizy legalizacyjnej'],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 11.03.2026 r. o zmianie ustawy o PIP oraz niektórych innych ustaw; ustawa z 09.07.2003 r. o zatrudnianiu pracowników tymczasowych',
  },
  {
    slide: 13,
    topic: 'countries',
    title: 'Armenia — pełna procedura',
    subtitle: 'Pobyt i praca są weryfikowane oddzielnie.',
    columns: [
      {
        heading: 'POBYT',
        items: [
          'ważny dokument podróży',
          'ważny paszport + wiza/karta pobytu/inny legalny tytuł; sam paszport nie tworzy prawa pobytu długoterminowego ani prawa do pracy',
          'kopia dokumentu/statusu w dokumentacji',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'oświadczenie do 24 miesięcy; alternatywnie zezwolenie lub ustawowe zwolnienie; sezonowe — zezwolenie sezonowe',
          'umowa zgodna z dokumentem legalizującym pracę',
          'monitoring dat',
        ],
      },
      {
        heading: 'OPŁATY PRACY',
        items: [
          '400 zł — oświadczenie',
          '200 zł — zezwolenie do 3 miesięcy',
          '400 zł — zezwolenie powyżej 3 miesięcy',
          '800 zł — delegowanie',
          '100 zł — sezonowe',
        ],
      },
    ],
    basis:
      'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 14,
    topic: 'countries',
    title: 'Białoruś — pełna procedura',
    subtitle: 'Pobyt i praca są weryfikowane oddzielnie.',
    columns: [
      {
        heading: 'POBYT',
        items: [
          'ważny dokument podróży',
          'ważny paszport + wiza/karta/inny legalny tytuł; Karta Polaka nie jest dokumentem pobytowym',
          'kopia dokumentu/statusu w dokumentacji',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'oświadczenie do 24 miesięcy; ważna Karta Polaka może dawać zwolnienie z zezwolenia na pracę, ale pobyt sprawdzamy osobno',
          'umowa zgodna z dokumentem legalizującym pracę',
          'monitoring dat',
        ],
      },
      {
        heading: 'OPŁATY PRACY',
        items: [
          '400 zł — oświadczenie',
          '200 zł — zezwolenie do 3 miesięcy',
          '400 zł — zezwolenie powyżej 3 miesięcy',
          '800 zł — delegowanie',
          '100 zł — sezonowe',
        ],
      },
    ],
    basis:
      'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622); ustawa z 07.09.2007 r. o Karcie Polaka',
  },
  {
    slide: 15,
    topic: 'countries',
    title: 'Mołdawia — pełna procedura',
    subtitle: 'Pobyt i praca są weryfikowane oddzielnie.',
    columns: [
      {
        heading: 'POBYT',
        items: [
          'ważny dokument podróży',
          'paszport biometryczny może umożliwiać ruch bezwizowy 90/180; alternatywnie wiza/karta/inny tytuł',
          'kopia dokumentu/statusu w dokumentacji',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'oświadczenie do 24 miesięcy; podczas legalnego ruchu bezwizowego praca jest możliwa tylko przy ważnej podstawie pracy',
          'umowa zgodna z dokumentem legalizującym pracę',
          'monitoring dat',
        ],
      },
      {
        heading: 'OPŁATY PRACY',
        items: [
          '400 zł — oświadczenie',
          '200 zł — zezwolenie do 3 miesięcy',
          '400 zł — zezwolenie powyżej 3 miesięcy',
          '800 zł — delegowanie',
          '100 zł — sezonowe',
        ],
      },
    ],
    basis:
      'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 16,
    topic: 'countries',
    title: 'Ukraina — system po 5 marca 2026 r.',
    subtitle:
      'Najważniejsze: ochrona czasowa jest obecnie osadzona w ustawie o udzielaniu cudzoziemcom ochrony, a część rozwiązań szczególnych działa na podstawie ustawy wygaszającej.',
    columns: [
      {
        heading: 'OCHRONA CZASOWA / UKR',
        items: [
          'beneficjenci ochrony czasowej są objęci ochroną do 4 marca 2027 r.',
          'PESEL ze statusem UKR służy praktycznej identyfikacji statusu',
          'pracę można wykonywać bez zezwolenia na podstawie powiadomienia',
        ],
      },
      {
        heading: 'LEGALNIE PRZEBYWAJĄCY UKRAIŃCY',
        items: [
          'przez okres przejściowy przewidziany ustawą także legalnie przebywający obywatele Ukrainy mogą pracować na podstawie powiadomienia bez wymogu posiadania ochrony czasowej',
          'nie wolno ograniczać tej ścieżki wyłącznie do statusu UKR',
        ],
      },
      {
        heading: 'INNE ŚCIEŻKI',
        items: [
          'Ukraina pozostaje w katalogu oświadczeniowym',
          'możliwe są też inne podstawy: karta pobytu, CUKR, pobyt stały, rezydent UE, zwolnienie ustawowe',
        ],
      },
    ],
    basis:
      'ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617)',
  },
  {
    slide: 17,
    topic: 'countries',
    title: 'Ukraina — powiadomienie o pracy',
    subtitle: 'Bez opłaty; składane po rozpoczęciu pracy.',
    columns: [
      {
        heading: 'TERMIN',
        items: ['7 dni od dnia rozpoczęcia pracy', 'elektronicznie przez praca.gov.pl', 'do właściwego PUP'],
      },
      {
        heading: 'PONOWNE POWIADOMIENIE',
        items: [
          'wymagane m.in. przy zmianie rodzaju umowy, stanowiska/rodzaju pracy, zmniejszeniu wymiaru/liczby godzin lub obniżeniu wynagrodzenia — zgodnie z ustawą',
          'termin dla wskazanych zmian: 7 dni od wystąpienia okoliczności',
        ],
      },
      {
        heading: 'ZASADA',
        items: [
          'powiadomienie legalizuje pracę w zakresie ustawy, nie pobyt',
          'przed pracą zawsze sprawdzić legalny pobyt',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203)',
  },
  {
    slide: 18,
    topic: 'countries',
    title: 'Ukraina — dokumenty przed zatrudnieniem',
    subtitle: 'Checklista dla agencji.',
    columns: [
      {
        heading: 'TOŻSAMOŚĆ / POBYT',
        items: [
          'ważny paszport lub właściwy dokument',
          'PESEL UKR, jeżeli osoba korzysta z ochrony czasowej',
          'wiza/karta/inny tytuł — jeżeli zatrudnienie opiera się na innym legalnym pobycie',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'ustalić: powiadomienie / oświadczenie / inne zwolnienie lub zezwolenie',
          'nie zakładać automatycznie jednej ścieżki dla każdego obywatela Ukrainy',
        ],
      },
      {
        heading: 'KADRY',
        items: ['umowa', 'ZUS/podatki', 'BHP/badania', 'monitoring statusu pobytowego i zmian warunków pracy'],
      },
    ],
    basis:
      'ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 26.06.1974 r. – Kodeks pracy',
  },
  {
    slide: 19,
    topic: 'countries',
    title: 'Status UKR — wyjazd i utrata',
    subtitle: 'Wyjazdy mają znaczenie dla ochrony czasowej.',
    columns: [
      {
        heading: 'WYJAZD',
        items: [
          'wyjazd z Polski na okres przekraczający 30 dni może skutkować utratą statusu UKR na zasadach ustawowych',
          'trzeba uwzględnić wyjątki i sposób ewidencji przekroczenia granicy przewidziane prawem',
        ],
      },
      {
        heading: 'PRACODAWCA',
        items: [
          'status należy weryfikować aktualnie, a nie wyłącznie przy pierwszym zatrudnieniu',
          'utrata podstawy pobytu może uniemożliwić dalszą pracę na dotychczasowej podstawie',
        ],
      },
      {
        heading: 'WAŻNE',
        items: ['status UKR nie jest tym samym co karta CUKR', 'po przejściu na CUKR zmienia się reżim pobytowy'],
      },
    ],
    basis:
      'ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); przepisy dotyczące ochrony czasowej i ewidencji statusu UKR',
  },
  {
    slide: 20,
    topic: 'countries',
    title: 'CUKR — warunki',
    subtitle: 'Procedura działa od 4 maja 2026 r. przez MOS.',
    columns: [
      {
        heading: 'KTO',
        items: [
          'obywatel Ukrainy lub uprawniony członek rodziny',
          'legalny pobyt w związku z ochroną czasową',
          'status UKR 4 czerwca 2025 r.',
          'status UKR w dniu składania wniosku',
          'nieprzerwany status UKR przez co najmniej 365 dni',
        ],
      },
      {
        heading: 'PROCEDURA',
        items: [
          'wniosek wyłącznie elektroniczny w MOS',
          'spełnienie wymagań identyfikacyjnych i dokumentowych',
          'organ weryfikuje aktualność statusu także w toku procedury',
        ],
      },
      {
        heading: 'OKRES',
        items: [
          'zezwolenie na pobyt czasowy na szczególnych zasadach — 3 lata',
          'karta z adnotacją „Poprzednio posiadacz ochrony czasowej”',
        ],
      },
    ],
    basis:
      'ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 12.12.2013 r. o cudzoziemcach',
  },
  {
    slide: 21,
    topic: 'countries',
    title: 'CUKR — prawa, podróże, wyjazd',
    subtitle: 'Po otrzymaniu CUKR osoba przechodzi z ochrony czasowej na szczególny pobyt czasowy.',
    columns: [
      {
        heading: 'PRACA',
        items: ['dostęp do rynku pracy bez dodatkowego zezwolenia na zasadach przewidzianych ustawą'],
      },
      {
        heading: 'SCHENGEN',
        items: [
          'CUKR + ważny dokument podróży: podróże po Schengen do 90 dni w każdym okresie 180 dni',
          'nie oznacza automatycznego prawa do pracy w innym państwie Schengen',
        ],
      },
      {
        heading: 'DŁUGI WYJAZD',
        items: [
          'karta CUKR jest anulowana w przypadku wyjazdu z Polski na co najmniej 6 miesięcy',
          'czas pobytu na CUKR może być uwzględniany przy rezydencie długoterminowym UE zgodnie z ustawą',
        ],
      },
    ],
    basis:
      'ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 12.12.2013 r. o cudzoziemcach; rozporządzenie (UE) 2016/399 – kodeks graniczny Schengen',
  },
  {
    slide: 22,
    topic: 'countries',
    title: 'CUKR — opłaty',
    subtitle: 'Opłaty pobytowe są odrębne od opłat za legalizację pracy.',
    columns: [
      {
        heading: 'ZEZWOLENIE',
        items: ['340 zł — opłata skarbowa'],
      },
      {
        heading: 'KARTA',
        items: ['100 zł — wydanie karty'],
      },
      {
        heading: 'ŁĄCZNIE',
        items: [
          '440 zł — standardowa suma tych dwóch opłat',
          'należy uwzględnić ewentualne szczególne zwolnienia/zasady, jeżeli dotyczą konkretnej osoby',
        ],
      },
    ],
    basis:
      'ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 16.11.2006 r. o opłacie skarbowej',
  },
  {
    slide: 23,
    topic: 'countries',
    title: 'Rosja i Gruzja',
    subtitle: 'Nie należą do aktualnej grupy oświadczeniowej.',
    columns: [
      {
        heading: 'ROSJA',
        items: ['brak nowych oświadczeń', 'legalny pobyt + zezwolenie na pracę albo konkretne zwolnienie'],
      },
      {
        heading: 'GRUZJA',
        items: [
          'od 1.12.2025 brak nowych oświadczeń',
          'paszport biometryczny może umożliwiać pobyt 90/180',
          'stare oświadczenia oceniamy według przepisów przejściowych i okresu ich ważności',
        ],
      },
      {
        heading: 'OPŁATY',
        items: [
          '200 zł — zezwolenie do 3 miesięcy',
          '400 zł — powyżej 3 miesięcy',
          '800 zł — delegowanie',
          '100 zł — sezonowe',
        ],
      },
    ],
    basis:
      'rozporządzenie MRPiPS z 21.11.2025 r. ws. państw objętych oświadczeniami (Dz.U. 2025 poz. 1617); ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622); ustawa z 12.12.2013 r. o cudzoziemcach',
  },
  {
    slide: 24,
    topic: 'countries',
    title: 'Grupa III — państwa trzecie',
    subtitle: 'Przykłady: Indie, Nepal, Filipiny, Uzbekistan, Kazachstan.',
    columns: [
      {
        heading: 'POBYT',
        items: ['paszport', 'wiza/karta/inny legalny tytuł', 'sprawdzenie, czy tytuł pozwala na pracę'],
      },
      {
        heading: 'PRACA',
        items: [
          'zezwolenie na pracę, jeśli brak zwolnienia',
          'właściwy model zależy od polskiego podmiotu, pełnionej funkcji albo delegowania',
          'praca sezonowa — odrębne zezwolenie',
        ],
      },
      {
        heading: 'DOKUMENTACJA',
        items: [
          'wniosek elektroniczny',
          'załączniki zgodnie z rozporządzeniem',
          'umowa zgodna z legalizacją',
          'monitoring zmian i terminów',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629); ustawa z 12.12.2013 r. o cudzoziemcach',
  },
  {
    slide: 25,
    topic: 'permits',
    title: 'Zezwolenia na pracę — aktualny system',
    subtitle: 'W materiale nie używamy A–E jako podstawowego aktualnego nazewnictwa formularzy.',
    columns: [
      {
        heading: 'POLSKI PODMIOT',
        items: [
          'zezwolenie na pracę cudzoziemca na rzecz polskiego podmiotu powierzającego pracę',
          'typowy model polskiego pracodawcy/agencji',
        ],
      },
      {
        heading: 'OKREŚLONA FUNKCJA',
        items: [
          'zezwolenie w związku z pełnieniem określonej funkcji',
          'm.in. ustawowo wskazane funkcje zarządcze, prowadzenie spraw określonych spółek, prokura',
        ],
      },
      {
        heading: 'DELEGOWANIE',
        items: [
          'zezwolenie dla cudzoziemca delegowanego przez podmiot zagraniczny na terytorium RP',
          'aktualny system ujmuje delegowanie według nowej ustawy',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629)',
  },
  {
    slide: 26,
    topic: 'permits',
    title: 'Zezwolenie — polski podmiot',
    subtitle: 'Najczęstszy model dla obywatela państwa trzeciego spoza procedury oświadczenia.',
    columns: [
      {
        heading: 'WNIOSEK',
        items: [
          'składa polski podmiot powierzający pracę',
          'elektronicznie przez praca.gov.pl',
          'do właściwego wojewody',
          'załączniki według ustawy i rozporządzenia',
        ],
      },
      {
        heading: 'PO DECYZJI',
        items: [
          'umowa zgodna z warunkami legalizacji',
          'kopia umowy do organu przed pracą, gdy obowiązek ma zastosowanie',
          'legalny pobyt sprawdzany oddzielnie',
        ],
      },
      {
        heading: 'OPŁATA',
        items: ['200 zł — praca do 3 miesięcy', '400 zł — praca powyżej 3 miesięcy'],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 27,
    topic: 'permits',
    title: 'Zezwolenie — określona funkcja',
    subtitle: 'Nie dotyczy zwykłego stanowiska pracowniczego.',
    columns: [
      {
        heading: 'ZAKRES',
        items: [
          'członek zarządu w przypadkach określonych ustawą',
          'prowadzenie spraw/reprezentacja wskazanych spółek',
          'prokurent',
        ],
      },
      {
        heading: 'ZWOLNIENIE CZASOWE',
        items: [
          'w określonych ustawą przypadkach zezwolenie nie jest wymagane przy krótkim pobycie związanym z pełnieniem funkcji — trzeba sprawdzić przesłanki i limit ustawowy',
        ],
      },
      {
        heading: 'DOKUMENTY',
        items: [
          'paszport',
          'dokumenty podmiotu',
          'dokument potwierdzający funkcję/umocowanie',
          'pozostałe załączniki wymagane przepisami',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629)',
  },
  {
    slide: 28,
    topic: 'permits',
    title: 'Zezwolenie — delegowanie',
    subtitle: 'Pracodawcą pozostaje podmiot zagraniczny.',
    columns: [
      {
        heading: 'KIEDY',
        items: [
          'cudzoziemiec jest kierowany do wykonywania pracy w Polsce przez podmiot zagraniczny',
          'trzeba ustalić rzeczywisty model delegowania i relacje między podmiotami',
        ],
      },
      {
        heading: 'DOKUMENTY',
        items: [
          'dokumenty podmiotu zagranicznego',
          'podstawa zatrudnienia i delegowania',
          'warunki wykonywania pracy w Polsce',
          'dokumenty cudzoziemca',
        ],
      },
      {
        heading: 'OPŁATA',
        items: [
          '800 zł za wniosek związany z delegowaniem',
          'dodatkowo sprawdzić obowiązki wynikające z przepisów o delegowaniu pracowników, jeżeli mają zastosowanie',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. dokumentów dołączanych do wniosku/oświadczenia (Dz.U. 2025 poz. 1629); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622); ustawa z 10.06.2016 r. o delegowaniu pracowników w ramach świadczenia usług',
  },
  {
    slide: 29,
    topic: 'permits',
    title: 'Praca sezonowa',
    subtitle: 'Odrębna ścieżka — nie zastępujemy jej oświadczeniem.',
    columns: [
      {
        heading: 'KIEDY',
        items: ['działalności określone w aktualnym rozporządzeniu sezonowym'],
      },
      {
        heading: 'PROCEDURA',
        items: ['wniosek elektroniczny', 'organ: starosta/PUP', 'legalny pobyt musi istnieć równolegle'],
      },
      {
        heading: 'OPŁATA',
        items: ['100 zł za wniosek o zezwolenie sezonowe'],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622); rozporządzenie RM z 25.11.2025 r. ws. działalności, w których wydaje się zezwolenia na pracę sezonową (Dz.U. 2025 poz. 1654)',
  },
  {
    slide: 30,
    topic: 'permits',
    title: 'Praca tymczasowa — agencja',
    subtitle: 'Legalizacja musi odpowiadać rzeczywistemu projektowi i pracodawcy użytkownikowi.',
    columns: [
      {
        heading: 'AGENCJA',
        items: [
          'jest pracodawcą pracownika tymczasowego',
          'sprawdza pobyt i podstawę pracy',
          'zawiera umowę i prowadzi dokumentację',
          'monitoruje terminy',
        ],
      },
      {
        heading: 'PRACODAWCA UŻYTKOWNIK',
        items: [
          'warunki pracy zgodne z uzgodnieniami i legalizacją',
          'wykonuje obowiązki przypisane mu ustawą',
          'zmiana użytkownika/projektu = ponowna kontrola legalizacyjna',
        ],
      },
      {
        heading: 'PRACOWNIK',
        items: [
          'ważny dokument podróży',
          'legalny pobyt',
          'ważna podstawa pracy',
          'BHP, badania i kwalifikacje zgodnie z prawem',
        ],
      },
    ],
    basis:
      'ustawa z 09.07.2003 r. o zatrudnianiu pracowników tymczasowych; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 26.06.1974 r. – Kodeks pracy',
  },
  {
    slide: 31,
    topic: 'stay',
    title: 'Rodzaje pobytu — mapa dokumentów',
    subtitle: 'Nie wszystkie dokumenty potocznie nazywane „kartą” są tym samym.',
    columns: [
      {
        heading: 'CZASOWE',
        items: ['pobyt czasowy', 'pobyt czasowy i praca', 'Niebieska Karta UE', 'CUKR'],
      },
      {
        heading: 'DŁUGOTERMINOWE',
        items: [
          'pobyt stały',
          'rezydent długoterminowy UE',
          'prawo stałego pobytu obywatela UE/członka rodziny — inny reżim',
        ],
      },
      {
        heading: 'OCHRONA / INNE',
        items: [
          'status uchodźcy',
          'ochrona uzupełniająca',
          'ochrona czasowa',
          'zgoda humanitarna',
          'zgoda tolerowana',
          'Karta Polaka — nie jest kartą pobytu',
        ],
      },
    ],
    basis:
      'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin; ustawa z 07.09.2007 r. o Karcie Polaka; ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203)',
  },
  {
    slide: 32,
    topic: 'stay',
    title: 'Pobyt czasowy i praca',
    subtitle: 'Jednolite zezwolenie pobytowo-pracownicze składa cudzoziemiec.',
    columns: [
      {
        heading: 'PROCEDURA',
        items: [
          'wniosek do wojewody',
          'cel pobytu powyżej 3 miesięcy',
          'dokumenty cudzoziemca i dane dotyczące zatrudnienia',
          'po pozytywnej decyzji — karta pobytu',
        ],
      },
      {
        heading: 'ZMIANA PRACY',
        items: [
          'zmiana pracodawcy lub warunków wymaga oceny, czy potrzebna jest zmiana zezwolenia albo nowy wniosek',
          'nie utożsamiać tej procedury z zezwoleniem na pracę składanym przez pracodawcę',
        ],
      },
      {
        heading: 'OPŁATY',
        items: [
          'opłata skarbowa i opłata za kartę wynikają z przepisów pobytowych',
          'nie są to opłaty 200/400/800 zł za zezwolenie na pracę',
        ],
      },
    ],
    basis: 'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 16.11.2006 r. o opłacie skarbowej',
  },
  {
    slide: 33,
    topic: 'stay',
    title: 'Rezydent długoterminowy UE',
    subtitle: 'Dotyczy obywateli państw trzecich, nie obywateli UE przyjeżdżających do Polski.',
    columns: [
      {
        heading: 'WARUNKI GŁÓWNE',
        items: [
          'co do zasady 5 lat legalnego i nieprzerwanego pobytu bezpośrednio przed wnioskiem, z ustawowymi zasadami zaliczania okresów',
          'stabilne i regularne źródło dochodu',
          'ubezpieczenie zdrowotne',
          'znajomość języka polskiego zgodnie z ustawą i wyjątkami',
        ],
      },
      {
        heading: 'SKUTEK',
        items: ['zezwolenie bezterminowe', 'karta pobytu podlega okresowej wymianie'],
      },
      {
        heading: 'PRACA',
        items: ['dostęp do rynku pracy bez zezwolenia na zasadach ustawowych'],
      },
    ],
    basis:
      'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 34,
    topic: 'stay',
    title: 'Pobyt stały',
    subtitle: 'Zezwolenie jest bezterminowe; karta jako dokument ma własny okres ważności.',
    columns: [
      {
        heading: 'KTO',
        items: [
          'tylko osoby spełniające konkretną ustawową podstawę — np. wybrane więzi z Polską/statusy wskazane w ustawie',
          'nie jest automatycznym etapem po pobycie czasowym',
        ],
      },
      {
        heading: 'PRACA',
        items: ['co do zasady bez zezwolenia na pracę na podstawie ustawowego zwolnienia'],
      },
      {
        heading: 'AGENCJA',
        items: [
          'sprawdzić decyzję/kartę i ważność dokumentu',
          'zachować kopię dokumentu',
          'standardowe obowiązki kadrowe',
        ],
      },
    ],
    basis:
      'ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 35,
    topic: 'stay',
    title: 'Karta Polaka',
    subtitle: 'Nie jest wizą ani kartą pobytu.',
    columns: [
      {
        heading: 'CO POTWIERDZA',
        items: ['przynależność do Narodu Polskiego na zasadach ustawy'],
      },
      {
        heading: 'PRACA',
        items: [
          'sama Karta Polaka nie daje prawa do pracy',
          'zwalnia z oświadczenia i zezwolenia tylko osobę przebywającą legalnie na podstawie z art. 3 ust. 3 ustawy (art. 3 ust. 5 pkt 1): wiza w celu innym niż turystyka i odwiedziny, pobyt czasowy, stempel z art. 108, ruch bezwizowy',
          'wiza turystyczna (01) albo w celu odwiedzin (02): praca niemożliwa także z Kartą Polaka',
        ],
      },
      {
        heading: 'POBYT',
        items: [
          'Karta Polaka nie daje prawa pobytu – musi istnieć osobna legalna podstawa pobytu',
          'posiadacz Karty może dostać wizę krajową (D), która pozwala na pracę bez zezwolenia',
          'pracodawca sprawdza Kartę Polaka, cel wizy i tytuł pobytowy oddzielnie',
        ],
      },
    ],
    basis:
      'ustawa z 07.09.2007 r. o Karcie Polaka; ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 36,
    topic: 'stay',
    title: 'Ochrona międzynarodowa i inne zgody',
    subtitle: 'Każdy status oceniamy osobno.',
    columns: [
      {
        heading: 'OCHRONA',
        items: ['status uchodźcy', 'ochrona uzupełniająca', 'ochrona czasowa'],
      },
      {
        heading: 'INNE',
        items: ['zgoda na pobyt ze względów humanitarnych', 'zgoda na pobyt tolerowany'],
      },
      {
        heading: 'PRACA',
        items: [
          'sprawdzić konkretny dokument i przepis o dostępie do rynku pracy',
          'nie zakładać, że wszystkie statusy działają identycznie',
          'zachować dokumentację potwierdzającą zwolnienie, jeżeli ma zastosowanie',
        ],
      },
    ],
    basis:
      'ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 37,
    topic: 'stay',
    title: 'Przekraczanie granicy z kartą pobytu',
    subtitle: 'Karta pobytu nie zastępuje paszportu.',
    columns: [
      {
        heading: 'POLSKA',
        items: [
          'ważny dokument podróży + ważna karta potwierdzają odpowiedni tytuł pobytowy',
          'po powrocie pracodawca nadal sprawdza aktualność prawa do pracy',
        ],
      },
      {
        heading: 'INNE PAŃSTWA SCHENGEN',
        items: [
          'co do zasady podróż do 90 dni w każdym okresie 180 dni przy spełnieniu warunków',
          'prawo do podróży nie oznacza prawa do pracy w państwie odwiedzanym',
        ],
      },
      {
        heading: 'KARTA INNEGO PAŃSTWA',
        items: ['może umożliwiać krótki pobyt w Polsce', 'sama nie legalizuje zatrudnienia w Polsce'],
      },
    ],
    basis:
      'rozporządzenie (UE) 2016/399 – kodeks graniczny Schengen; ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 38,
    topic: 'control',
    title: 'Minimalne stawki w Polsce — 2026',
    subtitle: 'Weryfikacja wynagrodzenia jest elementem legalnego zatrudnienia.',
    columns: [
      {
        heading: 'UMOWA O PRACĘ',
        items: ['minimalne wynagrodzenie od 1.01.2026: 4 806 zł brutto miesięcznie'],
      },
      {
        heading: 'UMOWY OBJĘTE STAWKĄ GODZINOWĄ',
        items: ['minimalna stawka godzinowa od 1.01.2026: 31,40 zł brutto'],
      },
      {
        heading: 'CUDZOZIEMIEC',
        items: [
          'nie można stosować niższych standardów tylko z powodu obywatelstwa',
          'przy oświadczeniu/zezwoleniu dodatkowo respektujemy warunki wynagrodzenia wynikające z przepisów legalizacyjnych',
        ],
      },
    ],
    basis:
      'rozporządzenie Rady Ministrów w sprawie wysokości minimalnego wynagrodzenia za pracę oraz minimalnej stawki godzinowej w 2026 r.; ustawa z 26.06.1974 r. – Kodeks pracy; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026)',
  },
  {
    slide: 39,
    topic: 'control',
    title: 'Aktualne opłaty za legalizację pracy',
    subtitle: 'Stan na 18 sierpnia 2026 r.',
    columns: [
      {
        heading: 'OŚWIADCZENIE',
        items: ['400 zł'],
      },
      {
        heading: 'ZEZWOLENIA',
        items: ['200 zł — praca do 3 miesięcy', '400 zł — praca powyżej 3 miesięcy', '800 zł — delegowanie'],
      },
      {
        heading: 'SEZONOWE',
        items: ['100 zł — wniosek o zezwolenie sezonowe', 'opłaty za pobyt/kartę są osobne'],
      },
    ],
    basis:
      'rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat związanych z zezwoleniami na pracę i oświadczeniami (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 40,
    topic: 'control',
    title: 'Teczka cudzoziemca — checklista audytowa',
    subtitle: 'Dokumentacja, którą CRM powinien wymuszać.',
    columns: [
      {
        heading: 'POBYT',
        items: [
          'paszport/dowód',
          'wiza/karta/status',
          'PESEL UKR/CUKR/Karta Polaka, jeśli dotyczy',
          'wyliczenie 90/180, jeśli dotyczy',
          'data ważności i skan dokumentu',
        ],
      },
      {
        heading: 'PRACA',
        items: [
          'oświadczenie/zezwolenie/powiadomienie/dowód zwolnienia',
          'potwierdzenie opłaty',
          'potwierdzenia zgłoszeń',
          'kopie dokumentów dotyczących zmian',
        ],
      },
      {
        heading: 'KADRY',
        items: [
          'umowa',
          'wersja zrozumiała dla cudzoziemca, jeśli wymagana',
          'kopia umowy przekazana organowi, jeśli wymagana',
          'ZUS, BHP, badania, wynagrodzenie',
          'alerty końca pobytu i prawa do pracy',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 26.06.1974 r. – Kodeks pracy; ustawa z 09.07.2003 r. o zatrudnianiu pracowników tymczasowych',
  },
  {
    slide: 41,
    topic: 'control',
    title: 'Kiedy informujemy urząd — tabela operacyjna',
    subtitle: 'Najważniejsze alerty do wdrożenia w CRM.',
    columns: [
      {
        heading: 'OŚWIADCZENIE',
        items: [
          'podjęcie pracy — 7 dni',
          'niepodjęcie — 14 dni od daty rozpoczęcia wskazanej w oświadczeniu',
          'inne zdarzenia — zgodnie z ustawowym katalogiem',
        ],
      },
      {
        heading: 'POWIADOMIENIE UKRAINA / OCHRONA',
        items: [
          'pierwsze powiadomienie — 7 dni od rozpoczęcia pracy',
          'ponowne powiadomienie przy wskazanych zmianach — 7 dni od zmiany',
        ],
      },
      {
        heading: 'ZEZWOLENIA / POBYT',
        items: [
          'każda zmiana podmiotu, funkcji, stanowiska, wynagrodzenia, wymiaru, miejsca/projektu lub statusu pobytowego wymaga kwalifikacji prawnej: brak działania / zawiadomienie / zmiana / nowy wniosek',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 12.12.2013 r. o cudzoziemcach',
  },
  {
    slide: 42,
    topic: 'control',
    title: 'Workflow CRM — końcowy proces',
    subtitle: 'Schemat, który ogranicza ryzyko nielegalnego zatrudnienia.',
    columns: [
      {
        heading: 'BRAK LEGALNEGO POBYTU LUB BRAK PRAWA DO PRACY = BRAK DOPUSZCZENIA DO PRACY',
        items: [],
      },
      {
        heading: '1. IDENTYFIKACJA',
        items: ['narodowość', 'paszport', 'data wjazdu', 'tytuł/status pobytowy', '90/180'],
      },
      {
        heading: '2. PRAWO DO PRACY',
        items: ['UE/EOG/CH', 'oświadczenie', 'zezwolenie', 'sezonowe', 'powiadomienie', 'zwolnienie ustawowe'],
      },
      {
        heading: '3. ZATRUDNIENIE I MONITORING',
        items: [
          'umowa',
          'kopia umowy do organu, gdy wymagana',
          'ZUS/BHP/badania',
          'alerty 7/14 dni',
          'alerty dat końcowych',
          'ponowna kontrola przy każdej zmianie projektu lub dokumentu',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (Dz.U. 2025 poz. 621, ze zm., w tym zmiana obowiązująca od 8.07.2026); ustawa z 12.12.2013 r. o cudzoziemcach; ustawa z 13.06.2003 r. o udzielaniu cudzoziemcom ochrony na terytorium RP; ustawa z 14.07.2006 r. o wjeździe, pobycie i wyjeździe obywateli państw członkowskich UE i członków ich rodzin; ustawa z 23.01.2026 r. o wygaszeniu rozwiązań wynikających z ustawy o pomocy obywatelom Ukrainy (...) (Dz.U. 2026 poz. 203); ustawa z 26.06.1974 r. – Kodeks pracy; ustawa z 09.07.2003 r. o zatrudnianiu pracowników tymczasowych',
  },
  {
    slide: 43,
    topic: 'permits',
    title: 'Agencja pracy tymczasowej — KRAZ',
    subtitle: 'Uzupełnienie (14.12.2026 r.): bez wpisu do KRAZ nie ma legalnej pracy tymczasowej cudzoziemca.',
    columns: [
      {
        heading: 'WPIS',
        items: [
          'Krajowy Rejestr Agencji Zatrudnienia prowadzi marszałek województwa',
          'opłata 1000 zł za wpis i za każdą zmianę',
          'numer KRAZ sprawdź w wyszukiwarce na praca.gov.pl',
        ],
      },
      {
        heading: 'CUDZOZIEMCY',
        items: [
          'oświadczenie/zezwolenie dla pracy tymczasowej – co do zasady dopiero 2 lata po wpisie do KRAZ (od 1.06.2025 r.)',
          'wyjątek: agencje zatrudniające cudzoziemców przed 1.06.2025 r., które złożyły wniosek do KRAZ do 31.08.2025 r.',
          'dokument legalizacyjny wskazuje rzeczywistego pracodawcę użytkownika i miejsce pracy',
        ],
      },
      {
        heading: 'OBOWIĄZKI',
        items: [
          'maks. 18 miesięcy u jednego użytkownika w okresie 36 miesięcy',
          'informacja roczna do marszałka do 31 stycznia',
          'rozliczenie ze starostą (oświadczenia) albo wojewodą (zezwolenia) jak każdy pracodawca',
          'pozorny outsourcing bez KRAZ = ryzyko odmowy i kar',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o rynku pracy i służbach zatrudnienia (Dz.U. 2025 poz. 620); ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (t.j. Dz.U. 2026 poz. 1603); ustawa z 09.07.2003 r. o zatrudnianiu pracowników tymczasowych',
  },
  {
    slide: 44,
    topic: 'control',
    title: 'Rozliczenie ze starostą i wojewodą',
    subtitle: 'Kto jest właściwy, co płacimy i co zgłaszamy.',
    columns: [
      {
        heading: 'STAROSTA (PUP)',
        items: [
          'oświadczenia i zezwolenia sezonowe',
          'właściwy według siedziby albo miejsca stałego pobytu pracodawcy',
          'opłata 400 zł (oświadczenie) / 100 zł (sezonowe) na rachunek PUP',
          'kopia umowy po polsku przed dopuszczeniem do pracy',
          'podjęcie pracy – 7 dni; niepodjęcie – 14 dni; wcześniejsze zakończenie – zgłoszenie (wpis wygasa)',
        ],
      },
      {
        heading: 'WOJEWODA WŁAŚCIWY',
        items: [
          'zezwolenie na pracę: wojewoda według siedziby pracodawcy (delegowanie: według miejsca pracy)',
          'pobyt czasowy i praca, Niebieska Karta UE, pobyt stały: wojewoda według miejsca pobytu cudzoziemca',
          'praca na warunkach z decyzji wojewody (pracodawca, stanowisko, wynagrodzenie)',
        ],
      },
      {
        heading: 'UKRAINA',
        items: [
          'powiadomienie do PUP – 7 dni od rozpoczęcia pracy, bez opłaty',
          'ponowne powiadomienie po zmianach – 7 dni',
        ],
      },
    ],
    basis:
      'ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (t.j. Dz.U. 2026 poz. 1603); ustawa z 12.12.2013 r. o cudzoziemcach; rozporządzenie MRPiPS z 20.11.2025 r. ws. opłat (Dz.U. 2025 poz. 1622)',
  },
  {
    slide: 45,
    topic: 'control',
    title: 'Wynagrodzenie cudzoziemca — obowiązkowe minimum',
    subtitle: 'Kontrola PIP i Straży Granicznej zaczyna się od listy płac.',
    columns: [
      {
        heading: 'PŁACA MINIMALNA 2026',
        items: [
          'umowa o pracę: 4 806 zł brutto miesięcznie (niepełny etat proporcjonalnie)',
          'zlecenie / usługi: 31,40 zł brutto za godzinę',
        ],
      },
      {
        heading: 'Z DOKUMENTU',
        items: [
          'kwota w oświadczeniu / zezwoleniu / decyzji wojewody to minimum – nie wolno płacić mniej',
          'wzrost płacy minimalnej = podwyżka bez nowego wniosku',
          'obniżka wynagrodzenia lub wymiaru = nowe oświadczenie/zezwolenie (Ukraina: ponowne powiadomienie)',
        ],
      },
      {
        heading: 'ZASADY',
        items: [
          'nie niżej niż pracownicy na porównywalnym stanowisku',
          'Niebieska Karta UE: ustawowy próg wynagrodzenia',
          'niewypłacone wynagrodzenie trzeba zapłacić za cały okres pracy',
        ],
      },
    ],
    basis:
      'rozporządzenie RM w sprawie minimalnego wynagrodzenia i minimalnej stawki godzinowej w 2026 r.; ustawa z 20.03.2025 r. o warunkach dopuszczalności powierzania pracy cudzoziemcom na terytorium RP (t.j. Dz.U. 2026 poz. 1603); ustawa z 12.12.2013 r. o cudzoziemcach; Kodeks pracy',
  },
]
