import type { ModuleKey } from '@/lib/modules'
import type { ViewArea } from '@/lib/team'

/**
 * SAMOUCZEK W PROGRAMIE („Samouczek krok po kroku”, od 20.12.2026).
 * Nakładka prowadzi po prawdziwym programie: przyciemnia ekran, podświetla jedno miejsce (przycisk, pozycję menu,
 * kartę) i mówi, co ono robi. Na krokach „Spróbuj sam” ekran się rozjaśnia i można wpisać prawdziwe dane:
 * „Zapisz” zapisuje naprawdę, „Zamknij samouczek” kończy bez zmian.
 *
 * Plik czysty (bez React i bazy): lista samouczków i wybór tych, które pasują do firmy – trybu (firma / biuro),
 * włączonych modułów (profil działalności z onboardingu i Ustawień programu) i uprawnień osoby.
 *
 * JAK DODAĆ KROK: `target` = selektor CSS miejsca na ekranie. Najlepiej `[data-tour="…"]` dopisane w komponencie
 * (test tests/tour/tours.test.ts sprawdza, że każdy taki znacznik istnieje w kodzie), `nav` = adres pozycji menu
 * bocznego (z `navGroup` = id zwijanej grupy, którą samouczek sam rozwinie). Nazwy przycisków pisz dokładnie
 * jak na ekranie (lib/si-msk/app-guide.ts). Gdy miejsca nie ma na ekranie (np. telefon, zwinięte menu),
 * krok pokazuje się na środku bez podświetlenia – dlatego tekst zawsze mówi też, gdzie to jest.
 *
 * DWA UKŁADY MENU: `body` opisuje układ klasyczny, `v2` to, co w nowym układzie jest inne (ścieżka w menu, nazwa
 * ekranu), `layout` pokazuje krok tylko w jednym z nich. Zmiana miejsca pozycji w components/nav/workspace-v2.ts
 * bez poprawki kroku = czerwony test.
 */

/** 'private' = konto prywatne (/prywatne): działa w obu trybach, bo księgowa też ma własne konto prywatne. */
export type TourMode = 'client' | 'accountant' | 'private'

export interface TourStep {
  title: string
  body: string
  /** Adres, na który samouczek przechodzi przed tym krokiem (bez parametrów porównuje sam adres). */
  route?: string
  /** Selektor CSS miejsca do podświetlenia (pierwszy widoczny element). */
  target?: string
  /** Pozycja menu bocznego do podświetlenia (adres linku). */
  nav?: string
  /** Id zwijanej grupy menu (`data-nav-group`), którą trzeba rozwinąć, żeby pozycja `nav` była widoczna. */
  navGroup?: string
  /** „Spróbuj sam”: bez przyciemnienia, można pracować na prawdziwych danych; karta w rogu ekranu. */
  practice?: boolean
  /** Krok tylko, gdy moduł jest włączony w firmie. */
  module?: ModuleKey
  /** Krok tylko, gdy osoba widzi ten obszar (uprawnienia roli). */
  area?: ViewArea
  /** Krok tylko w jednym układzie programu (flaga workspace_v2); brak = w obu. */
  layout?: 'classic' | 'v2'
  /** Zmiany kroku w nowym układzie: inne miejsce w menu, inny tekst. Pilnuje tego tests/tour/tours.test.ts. */
  v2?: Partial<Pick<TourStep, 'title' | 'body' | 'target'>>
  /** Specjalny krok: lista włączonych modułów firmy z przyciskami do ich samouczków. */
  special?: 'modules'
}

export interface TourDef {
  id: string
  title: string
  /** Jedno zdanie na liście samouczków. */
  summary: string
  /** Szacowany czas w minutach. */
  minutes: number
  mode: TourMode
  /** Grupa na liście: najpierw start, potem codzienna praca, potem moduły z profilu firmy. */
  group: 'start' | 'codzienne' | 'prywatne' | 'moduly'
  /** Samouczek tylko, gdy moduł jest włączony (moduły włączane na życzenie: tylko gdy na pewno włączony). */
  module?: ModuleKey
  /** Samouczek tylko, gdy osoba widzi ten obszar. */
  area?: ViewArea
  steps: TourStep[]
}

export interface TourContext {
  mode: Exclude<TourMode, 'private'>
  /** Osoba jest na koncie prywatnym (/prywatne): lista pokazuje tylko samouczki konta prywatnego. */
  personal?: boolean
  /** Moduły włączone w firmie (brak = jeszcze nie wiadomo, wtedy nic nie ukrywamy). */
  modules?: Partial<Record<ModuleKey, boolean>> | null
  /** Osoba ma włączony nowy układ (menu „Dziś | Dokumenty | Sprzedaż…”). */
  workspaceV2?: boolean
  /** Obszary, które osoba widzi (brak = jeszcze nie wiadomo). */
  view?: Partial<Record<ViewArea, boolean>> | null
}

/** Moduły wyłączone w nowej firmie (włączane na życzenie) – samouczek pokazujemy dopiero, gdy wiadomo, że są włączone. */
export const OPT_IN_MODULES: readonly ModuleKey[] = [
  'site_workers',
  'cash_register',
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
  'purchase_orders',
  'nonconformities',
]

export const TOUR_GROUPS: Record<TourDef['group'], string> = {
  start: 'Na początek',
  codzienne: 'Codzienna praca',
  prywatne: 'Konto prywatne',
  moduly: 'Moduły Twojej firmy',
}

const MAIN = 'main h1'

/**
 * Samouczek modułu: krok 1 pokazuje pozycję w menu (`at` = dział w układzie klasycznym i nowym), krok 2 na ekranie
 * modułu mówi, od czego zacząć (ten sam tekst w obu układach = jedno nagranie głosu).
 */
function moduleTour(m: {
  id: string
  title: string
  summary: string
  module: ModuleKey
  area?: ViewArea
  menu: string
  href: string
  navGroup: string
  at: [classic: string, v2: string]
  start: [title: string, body: string]
}): TourDef {
  const where = (dept: string) => `Znajdziesz to w menu ${dept} → „${m.menu}”.`
  return {
    id: m.id,
    title: m.title,
    summary: m.summary,
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: m.module,
    area: m.area ?? 'invoices',
    steps: [
      {
        title: m.menu,
        body: where(m.at[0]),
        nav: m.href,
        navGroup: m.navGroup,
        ...(m.at[0] === m.at[1] ? {} : { v2: { body: where(m.at[1]) } }),
      },
      { title: m.start[0], body: m.start[1], route: m.href, target: MAIN },
    ],
  }
}

/** Pierwszy samouczek konta firmowego; link do wysłania: /client?samouczek=1 */
export const FIRM_TOUR_ID = 'pierwsze-kroki'

export const TOURS: TourDef[] = [
  // ───────────── Tryb użytkownika (firma) ─────────────
  {
    id: FIRM_TOUR_ID,
    title: 'Pierwsze kroki w MiSK',
    summary: 'Gdzie co jest: panel, menu, przycisk „+ Nowy”, MiSKa i moduły dopasowane do Twojej firmy.',
    minutes: 3,
    mode: 'client',
    group: 'start',
    steps: [
      {
        title: 'Witaj w MiSK!',
        body: 'Pokażę Ci w kilku krokach, gdzie co jest. Ciemniejsze tło to część, która teraz nie jest ważna, a jasne miejsce to to, o czym mówię. W każdej chwili możesz kliknąć „Zamknij” i wrócić tu później z ikony czapki w górnym pasku.',
        route: '/client',
      },
      {
        title: 'Panel klienta',
        body: 'To Twój pulpit. Na górze bilans miesiąca: sprzedaż, zakupy, szacunek ПДВ i podatku (miesiąc zmieniasz strzałkami). Niżej karta „Co trzeba zrobić” i kwoty do zapłaty od księgowej.',
        route: '/client',
        target: '[data-tour="client-month"]',
        v2: {
          title: 'Dziś – sprawy do decyzji',
          body: 'Tu zaczynasz dzień. Karta „Do decyzji” pokazuje trzy najważniejsze sprawy: co to jest, do kiedy, na jaką kwotę i przycisk, który od razu prowadzi do załatwienia. Resztę otworzysz przyciskiem „Wszystkie sprawy”. Gdy programowi nie uda się czegoś sprawdzić, napisze to wprost.',
          target: '[data-tour="today-decisions"]',
        },
      },
      {
        title: 'Pieniądze i podatki w skrócie',
        body: 'Pod sprawami są kwoty: rachunki, klienci po terminie, wszystkie należności, wynik z faktur oraz podatki i ЄСВ. Kliknij kwotę, a zobaczysz, z czego się składa. Niżej na tym ekranie jest pełny bilans miesiąca, zestawienia i Twoje kafelki.',
        route: '/client',
        target: '[data-tour="today-money"]',
        layout: 'v2',
      },
      {
        title: 'Ułóż pulpit po swojemu',
        body: 'Karty działają jak widżety w telefonie. Tym przyciskiem zmienisz ich kolejność i ukryjesz te, których nie potrzebujesz. Strzałka na górnej krawędzi karty ją zwija.',
        route: '/client',
        target: '[data-tour="uloz-pulpit"]',
      },
      {
        title: 'Konfiguracja konta',
        body: 'Ta karta pokazuje, co jeszcze trzeba ustawić: dane firmy, rachunek bankowy i adres e-mail do faktur. Przy każdym kroku jest przycisk, który prowadzi prosto do właściwego miejsca. Gdy wszystko jest gotowe, karta znika.',
        route: '/client',
        target: '[data-tour="setup-progress"]',
      },
      {
        title: 'Menu boczne',
        body: 'Menu jest ułożone według pytań: co sprzedałem (Sprzedaż), co kupiłem (Zakupy i koszty), ile mam pieniędzy (Pieniądze), a niżej Kadry, Firma i komunikacja. Grupy rozwijasz kliknięciem. Pokazują się tylko moduły włączone w Twojej firmie.',
        target: '[data-sidebar="sidebar"] [data-sidebar="content"]',
        v2: {
          body: '„Dziś” to sprawy do załatwienia, a „Dokumenty” to wszystkie pliki firmy. „Sprzedaż” i „Koszty” to faktury, „Pieniądze” to rachunki, podatki i ЄСВ, a „Operacje” to między innymi projekty, magazyn i pojazdy. Kadry, raporty, wiadomości i ustawienia są w „Więcej”. Działy rozwijasz strzałką. Widzisz tylko to, co jest włączone w Twojej firmie.',
        },
      },
      {
        title: 'Przycisk „+ Nowy”',
        body: 'Najszybsza droga do dodania czegokolwiek: zdjęcie lub plik dokumentu, wystawienie faktury, faktura kosztowa, pytanie do MiSKi albo nowa wiadomość. Na telefonie to samo jest pod „+” w dolnym pasku.',
        target: '[data-tour="new-menu"]',
        v2: {
          body: 'Najszybsza droga do dodania czegokolwiek: zdjęcie lub plik dokumentu, wystawienie faktury, faktura kosztowa, pytanie do MiSKi albo nowa wiadomość. Sam dokument dodasz też ikoną aparatu przy „Dokumenty” w menu, a na telefonie przyciskiem „+ Skanuj” na dole ekranu.',
        },
      },
      {
        title: 'Przełącznik firm',
        body: 'Jeśli masz kilka firm, tutaj przełączasz się między nimi.',
        target: '[data-tour="company-switcher"]',
        v2: {
          body: 'Jeśli masz kilka firm, tutaj przełączasz się między nimi. Po zmianie firmy przycisk „Wróć do” przywraca poprzednią jednym kliknięciem.',
        },
      },
      {
        title: 'Powiadomienia',
        body: 'Dzwonek pokazuje, co się wydarzyło: pytania księgowej, nowe faktury, terminy podatków i przypomnienia.',
        target: '[data-tour="notifications"]',
      },
      {
        title: 'MiSKa – Twoja asystentka',
        body: 'Okrągła ikona w prawym dolnym rogu otwiera MiSKę. Zapytaj ją po ludzku: „ile mam ПДВ do zapłaty?”, „gdzie dodam kontrahenta?”, „wystaw fakturę dla …”. Odpowiada na podstawie danych Twojej firmy.',
        target: '[data-tour="miska-chat"]',
        module: 'si_msk',
      },
      {
        title: 'Moduły dopasowane do Twojej firmy',
        body: 'Na podstawie profilu działalności włączyliśmy te moduły. Każdy ma swój krótki samouczek. Moduły włączasz i wyłączasz w Ustawienia → „Ustawienia programu”.',
        special: 'modules',
        v2: {
          body: 'Na podstawie profilu działalności włączyliśmy te moduły. Każdy ma swój krótki samouczek. Moduły włączasz i wyłączasz w „Więcej” → Ustawienia → „Ustawienia programu”.',
        },
      },
      {
        title: 'Pomyłka? „Cofnij ruch”',
        body: 'Kliknij swoje inicjały w prawym górnym rogu i wybierz „Cofnij ruch”. Zobaczysz listę swoich ostatnich zmian i przywrócisz dane sprzed zmiany. Wystawionej faktury i wysyłki do urzędu tak nie cofniesz.',
        target: ':has(> [data-tour="account-menu"])',
      },
      {
        title: 'Prawy przycisk myszy',
        body: 'Na komputerze kliknij prawym przyciskiem fakturę albo inny wiersz listy: zobaczysz, co można z nim zrobić. Na lewym menu ukryjesz w ten sposób pozycje, których nie używasz, i pokażesz je z powrotem. Zwykłe menu przeglądarki otwiera Shift + prawy przycisk.',
      },
      {
        title: 'Klasyczny układ jednym kliknięciem',
        body: 'Wolisz poprzednie menu? Kliknij swoje imię w prawym górnym rogu i wybierz „Klasyczny układ”. Dane i ustawienia zostają bez zmian, a do nowego układu wrócisz w tym samym miejscu.',
        target: ':has(> [data-tour="account-menu"])',
        layout: 'v2',
      },
      {
        title: 'Samouczki zawsze pod ręką',
        body: 'Gdy zapomnisz, gdzie coś jest, kliknij ikonę czapki w górnym pasku. Znajdziesz tam wszystkie samouczki: pierwszą fakturę, kontrahentów, dokumenty kosztowe i moduły Twojej firmy.',
        target: '[data-tour="tour-button"]',
      },
    ],
  },
  {
    id: 'lista-mailingowa',
    title: 'Lista mailingowa',
    summary: 'Jak zapytać wiele firm o zgodę i wysłać im ofertę.',
    minutes: 2,
    mode: 'client',
    group: 'codzienne',
    steps: [
      {
        title: 'Dodaj adresy',
        body: 'Otwórz Pocztę i kliknij „Lista mailingowa”. Wgraj plik Excel z firmami albo wklej adresy i napisz, skąd je masz. To źródło MiSK wpisze w mailu.',
        route: '/poczta/mailing',
        target: '[data-tour="mailing-import"]',
      },
      {
        title: 'Najpierw zgoda, potem oferta',
        body: 'W zakładce „Szablony” przygotuj pytanie o zgodę i ofertę. Pierwszy mail tylko pyta. Gdy firma odpisze TAK, MiSK sam wyśle ofertę.',
        route: '/poczta/mailing',
      },
      {
        title: 'Kolejka i czerwone adresy',
        body: 'Zaznacz firmy albo kliknij „Zaznacz wszystkie”, potem „Dodaj do kolejki” i „Uruchom”. Adres na czerwono dostał już maila, więc MiSK nie wyśle do niego drugi raz bez Twojego potwierdzenia. Firmy, które poprosiły o usunięcie, są w zakładce „Zablokowane”.',
        route: '/poczta/mailing',
        target: '[data-tour="mailing-lista"]',
      },
    ],
  },
  {
    id: 'pierwsza-faktura',
    title: 'Wystaw pierwszą fakturę',
    summary: 'Krok po kroku przez nową fakturę sprzedaży: nabywca, pozycje, zapis szkicu albo wystawienie.',
    minutes: 4,
    mode: 'client',
    group: 'codzienne',
    area: 'invoices',
    steps: [
      {
        title: 'Faktury w menu',
        body: 'Faktury sprzedaży są w menu Sprzedaż → „Faktury”. Tam widzisz wszystkie wystawione faktury.',
        nav: '/invoices',
        navGroup: 'invoices',
      },
      {
        title: 'Przycisk „Nowa faktura”',
        body: 'Ten przycisk otwiera formularz nowej faktury. Kliknij go albo „Dalej”.',
        route: '/invoices',
        target: '[data-tour="new-invoice"]',
      },
      {
        title: 'Nabywca',
        body: 'Wpisz kod nabywcy: ЄДРПОУ (8 cyfr), РНОКПП (10) albo ІПН (12). Możesz też zacząć pisać nazwę w polu wyszukiwania – podpowiemy kontrahentów, którym już wystawiałeś faktury.',
        route: '/invoices/new',
        target: '[data-tour="invoice-buyer"]',
      },
      {
        title: 'Daty i płatność',
        body: 'Data wystawienia, data sprzedaży, termin i sposób płatności oraz konto bankowe. Zwykle wystarczą wartości domyślne.',
        route: '/invoices/new',
        target: '[data-tour="invoice-dates"]',
      },
      {
        title: 'Pozycje faktury',
        body: 'Dodaj towary lub usługi: nazwa, ilość, cena i stawka ПДВ. Pozycje z „Cennika usług i produktów” wybierzesz z listy, a sumy liczą się same.',
        route: '/invoices/new',
        target: '[data-tour="invoice-items"]',
      },
      {
        title: 'Zapisz szkic albo wystaw',
        body: '„Zapisz szkic” zapisuje fakturę bez wystawiania (możesz do niej wrócić). „Wystaw fakturę” nadaje numer i zapisuje gotowy dokument. „Wystaw i drukuj” od razu otwiera wydruk.',
        route: '/invoices/new',
        target: '[data-tour="invoice-actions"]',
      },
      {
        title: 'Spróbuj sam',
        body: 'Ekran jest teraz odblokowany. Możesz wypełnić prawdziwą fakturę i kliknąć „Zapisz szkic” albo „Wystaw fakturę” – zapisze się naprawdę. Jeśli tylko się rozglądasz, kliknij „Zakończ” i nic się nie zapisze.',
        route: '/invoices/new',
        practice: true,
      },
    ],
  },
  {
    id: 'kontrahenci',
    title: 'Dodaj kontrahenta',
    summary: 'Skąd biorą się kontrahenci, jak dodać nowego (przez kod na fakturze) i gdzie jest ich kartoteka.',
    minutes: 2,
    mode: 'client',
    group: 'codzienne',
    area: 'invoices',
    steps: [
      {
        title: 'Kontrahenci zbierają się sami',
        body: 'Nie trzeba ich przepisywać: lista odbiorców i dostawców tworzy się sama z faktur sprzedaży, zdjęć faktur i importu z innego programu.',
        route: '/invoices/contractors',
        target: MAIN,
      },
      {
        title: 'Lista i wyszukiwanie',
        body: 'Zakładki „Wszyscy”, „Odbiorcy” i „Dostawcy” oraz szukanie po nazwie, kodzie albo mieście. Kliknięcie nazwy otwiera kartotekę: dane, faktury, płatności i nietypowy termin płatności z umowy.',
        route: '/invoices/contractors',
        target: '[data-tour="contractors-list"]',
      },
      {
        title: 'Nowy kontrahent = nowa faktura',
        body: 'Nowego odbiorcę dodajesz, wystawiając mu fakturę: kliknij „Wystaw fakturę”, wpisz kod i nazwę, a po zapisaniu kontrahent będzie już na liście.',
        route: '/invoices/contractors',
        target: '[data-tour="contractors-new"]',
      },
      {
        title: 'Spróbuj sam',
        body: 'Kliknij „Wystaw fakturę”, wpisz kod kontrahenta i zapisz szkic – kontrahent zostanie zapamiętany. „Zakończ” zamyka samouczek bez zmian.',
        route: '/invoices/contractors',
        practice: true,
      },
    ],
  },
  {
    id: 'dokumenty-kosztowe',
    title: 'Dodaj fakturę kosztową lub dokument',
    summary: 'Jak przesłać księgowej zdjęcie paragonu, PDF faktury albo inny dokument.',
    minutes: 2,
    mode: 'client',
    group: 'codzienne',
    area: 'documents',
    steps: [
      {
        title: 'Moje dokumenty',
        body: 'Wszystkie dokumenty firmy są w Zakupy i koszty → „Moje dokumenty”: dodane w programie, przez WhatsApp i z maili przekazanych na adres firmy.',
        nav: '/client/documents',
        navGroup: 'purchases',
        v2: {
          body: 'Wszystkie dokumenty firmy są w menu pod „Dokumenty”: dodane w programie, przez WhatsApp i z maili przekazanych na adres firmy. Ikona aparatu obok od razu otwiera dodawanie dokumentu, a na telefonie robi to „+ Skanuj” na dole ekranu.',
        },
      },
      {
        title: 'Przycisk „Dodaj dokument”',
        body: 'Wybierz plik albo przeciągnij go z dysku. Nie musisz wybierać rodzaju – AI sama rozpozna fakturę kosztową, paragon, umowę czy wyciąg i odłoży dokument we właściwe miejsce.',
        route: '/client/documents',
        target: '[data-tour="add-document"]',
      },
      {
        title: 'Spróbuj sam',
        body: 'Kliknij „Dodaj dokument” i wgraj prawdziwy plik albo zamknij okno przyciskiem „Anuluj”. Gdy okno jest otwarte, samouczek czeka.',
        route: '/client/documents',
        practice: true,
      },
    ],
  },
  {
    id: 'pieniadze',
    title: 'Rachunki, wyciągi i podatki do zapłaty',
    summary:
      'Gdzie są rachunki firmy, wyciągi bankowe, faktury do zapłacenia z kodem QR i kwoty podatków i ЄСВ od księgowej.',
    minutes: 2,
    mode: 'client',
    group: 'codzienne',
    area: 'documents',
    steps: [
      {
        title: 'Rachunki firmy',
        body: 'Pieniądze → „Rachunki firmy”: konta firmy, saldo, zakładki „Wyciągi bankowe” i „Kasa”. Wyciąg wgrywasz przeciągając plik z banku, a połączenie z bankiem ustawisz w Ustawienia → Integracje.',
        nav: '/invoices/bank/accounts',
        navGroup: 'money',
        v2: {
          body: 'Pieniądze → „Rachunki firmy”: konta firmy, saldo, zakładki „Wyciągi bankowe” i „Kasa”. Wyciąg wgrywasz przeciągając plik z banku, a połączenie z bankiem ustawisz w „Więcej” → Ustawienia → Integracje.',
        },
      },
      {
        title: 'Do zapłacenia: kod QR do przelewu',
        body: 'Pieniądze → „Do zapłacenia”: faktury zakupu od najbliższego terminu. Dodaj je przyciskiem „Dodaj faktury”, zeskanuj kod QR w aplikacji banku i kliknij „Zapłacono”.',
        nav: '/invoices/do-zaplacenia',
        navGroup: 'money',
      },
      {
        title: 'Податки та ЄСВ',
        body: 'Pieniądze → „Податки та ЄСВ”: kwoty do zapłaty, które przysłała księgowa, z terminem i numerem rachunku do skopiowania. Po zapłacie kliknij „Zapłacone” na Panelu klienta.',
        nav: '/client/taxes',
        navGroup: 'money',
        v2: {
          body: 'Pieniądze → „Податки та ЄСВ”: kwoty do zapłaty, które przysłała księgowa, z terminem i numerem rachunku do skopiowania. Po zapłacie kliknij „Zapłacone” na ekranie „Dziś”.',
        },
      },
    ],
  },
  {
    id: 'dostepy',
    title: 'Zaproś księgową i współpracowników',
    summary: 'Jak dać dostęp do firmy księgowej, wspólnikowi albo pracownikowi.',
    minutes: 2,
    mode: 'client',
    group: 'codzienne',
    area: 'team',
    steps: [
      {
        title: 'Dostępy firmy',
        body: 'W menu Firma → „Dostępy firmy” widzisz wszystkie osoby z dostępem do firmy i ich role.',
        nav: '/client/my-accountants',
        navGroup: 'company',
        v2: {
          body: 'W menu „Więcej” → Firma → „Dostępy firmy” widzisz wszystkie osoby z dostępem do firmy i ich role.',
        },
      },
      {
        title: 'Zaproś osobę',
        body: 'Kliknij „Zaproś osobę”, wpisz e-mail i wybierz rolę (np. Księgowa, Fakturzysta, Pracownik). Osoba dostanie e-mail z zaproszeniem, a Ty w każdej chwili zmienisz jej uprawnienia albo odbierzesz dostęp.',
        route: '/client/my-accountants',
        target: '[data-tour="team-invite"]',
      },
    ],
  },

  // ───────────── Moduły (profil działalności) ─────────────
  {
    id: 'modul-cykliczne',
    title: 'Faktury cykliczne',
    summary: 'Faktury wystawiane co miesiąc same (abonamenty, najem, stała obsługa).',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'recurring',
    area: 'invoices',
    steps: [
      {
        title: 'Faktury cykliczne',
        body: 'Sprzedaż → „Faktury cykliczne”: harmonogramy faktur wystawianych co miesiąc. Ustawiasz nabywcę, pozycje i dzień wystawienia, a program wystawia je sam.',
        nav: '/invoices/recurring',
        navGroup: 'invoices',
      },
      {
        title: 'Lista harmonogramów',
        body: 'Tu widzisz wszystkie harmonogramy i kiedy wystawią kolejną fakturę. Harmonogram możesz też utworzyć z gotowej faktury.',
        route: '/invoices/recurring',
        target: MAIN,
      },
    ],
  },
  {
    id: 'modul-projekty',
    title: 'Projekty i budżety',
    summary: 'Przychody i koszty przypisane do projektu albo budowy, budżet i opłacalność.',
    minutes: 2,
    mode: 'client',
    group: 'moduly',
    module: 'projects',
    area: 'invoices',
    steps: [
      {
        title: 'Projekty',
        body: 'Sprzedaż → „Projekty”: każda budowa, zlecenie albo projekt ma swoją kartę z budżetem, fakturami, kosztami i wynikiem.',
        nav: '/invoices/projects',
        navGroup: 'invoices',
        v2: {
          body: 'Operacje → „Projekty”: każda budowa, zlecenie albo projekt ma swoją kartę z budżetem, fakturami, kosztami i wynikiem.',
        },
      },
      {
        title: 'Nowy projekt',
        body: 'Kliknij „Nowy projekt”, wpisz nazwę i klienta. Potem przy fakturach sprzedaży i kosztowych wybierasz projekt, a program liczy, ile na nim zarabiasz.',
        route: '/invoices/projects',
        target: MAIN,
      },
      {
        title: 'Projekt informatyczny',
        body: 'Masz aplikację albo stronę? W nowym projekcie wybierz rodzaj „Projekt informatyczny”. Zapiszesz, ile miesięcznie kosztują domena, serwer i inne usługi, a jedną fakturę rozbijesz na kilka projektów.',
        route: '/invoices/projects',
      },
    ],
  },
  {
    id: 'modul-oferty',
    title: 'Oferty dla klientów',
    summary: 'Oferta z cennika, wydruk dla klienta i faktura z oferty jednym kliknięciem.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'offers',
    area: 'invoices',
    steps: [
      {
        title: 'Oferty',
        body: 'Sprzedaż → „Oferty”: oferty z pozycjami z cennika usług, wydruk dla klienta, a po akceptacji – faktura z oferty bez przepisywania.',
        nav: '/invoices/offers',
        navGroup: 'invoices',
      },
      {
        title: 'Lista ofert',
        body: 'Tu są wszystkie oferty z ich statusem. Nową dodasz przyciskiem „Nowa oferta”.',
        route: '/invoices/offers',
        target: MAIN,
      },
    ],
  },
  {
    id: 'modul-wz',
    title: 'WZ – wydania towaru',
    summary: 'Dokumenty WZ dla klientów i faktura z jednej lub kilku WZ.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'wz',
    area: 'invoices',
    steps: [
      {
        title: 'WZ (wydania towaru)',
        body: 'Sprzedaż → „WZ (wydania towaru)”: dokument wydania z cenami albo bez, a potem faktura z jednej lub kilku WZ.',
        nav: '/invoices/wz',
        navGroup: 'invoices',
      },
    ],
  },
  {
    id: 'modul-magazyn',
    title: 'Magazyn',
    summary: 'Stany magazynowe, przyjęcia i wydania towaru.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'warehouse',
    area: 'invoices',
    steps: [
      {
        title: 'Magazyn',
        body: 'Firma → „Magazyn”: stany towarów, przyjęcia z faktur zakupu, wydania i remanent. Sprzedaż z faktur zdejmuje towar ze stanu.',
        nav: '/invoices/warehouse',
        navGroup: 'company',
        v2: {
          body: 'Operacje → „Magazyn”: stany towarów, przyjęcia z faktur zakupu, wydania i remanent. Sprzedaż z faktur zdejmuje towar ze stanu.',
        },
      },
      {
        title: 'Stany i ruchy',
        body: 'Tu widzisz, ile czego masz i jaka jest wartość magazynu. Przy każdej pozycji są jej ruchy.',
        route: '/invoices/warehouse',
        target: MAIN,
      },
    ],
  },
  {
    id: 'modul-przechowalnia',
    title: 'Przechowalnia opon',
    summary: 'Hotel opon: klienci, komplety, miejsca w magazynie i przypomnienia o wymianie.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'tire_storage',
    area: 'invoices',
    steps: [
      {
        title: 'Przechowalnia opon',
        body: 'Sprzedaż → „Przechowalnia opon”: klienci i ich pojazdy, komplety opon ze zdjęciami, miejsca w magazynie z etykietami QR i przypomnienia o sezonowej wymianie.',
        nav: '/przechowalnia',
        navGroup: 'invoices',
        v2: {
          body: 'Operacje → „Przechowalnia opon”: klienci i ich pojazdy, komplety opon ze zdjęciami, miejsca w magazynie z etykietami QR i przypomnienia o sezonowej wymianie.',
        },
      },
    ],
  },
  {
    id: 'modul-wizyty',
    title: 'Wizyty i rezerwacje',
    summary: 'Kalendarz wizyt klientów, usługi, pracownicy i przypomnienia SMS.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'bookings',
    area: 'invoices',
    steps: [
      {
        title: 'Wizyty i rezerwacje',
        body: 'Sprzedaż → „Wizyty i rezerwacje”: kalendarz wizyt bez podwójnych rezerwacji, przypomnienia dla klientów i lista oczekujących na wolny termin.',
        nav: '/wizyty',
        navGroup: 'invoices',
        v2: {
          body: 'Operacje → „Wizyty i rezerwacje”: kalendarz wizyt bez podwójnych rezerwacji, przypomnienia dla klientów i lista oczekujących na wolny termin.',
        },
      },
    ],
  },
  {
    id: 'modul-kadry',
    title: 'Kadry i płace',
    summary: 'Pracownicy, umowy, listy obecności i rachunki, urlopy i listy płac.',
    minutes: 2,
    mode: 'client',
    group: 'moduly',
    module: 'hr',
    area: 'hr',
    steps: [
      {
        title: 'Kadry i płace',
        body: 'Grupa „Kadry i płace” w menu: pracownicy, umowy, listy obecności i rachunki, czas pracy, dokumenty kadrowe i badania.',
        nav: '/hr',
        navGroup: 'hr',
        v2: {
          body: '„Więcej” → „Kadry i płace” (a po przypięciu pinezką „Kadry” w głównym menu): pracownicy, umowy, listy obecności i rachunki, czas pracy, dokumenty kadrowe i badania.',
        },
      },
      {
        title: 'Dodaj pracownika',
        body: 'Na ekranie „HR i Kadry” kliknij „Dodaj pracownika”, wpisz dane i umowę. Listy płac od księgowej wgrasz też jako PDF – program sam przepisze kwoty.',
        route: '/hr',
        target: MAIN,
      },
    ],
  },
  {
    id: 'modul-pojazdy',
    title: 'Pojazdy firmy',
    summary: 'Samochody firmowe, przeglądy, ubezpieczenia, tankowania i koszty aut.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'vehicles',
    area: 'fleet',
    steps: [
      {
        title: 'Pojazdy',
        body: 'Firma → „Pojazdy”: „Dodaj auto”, a potem przeglądy, ubezpieczenia, tankowania i koszty każdego auta z przypomnieniami o terminach.',
        nav: '/client/vehicles',
        navGroup: 'company',
        v2: {
          body: 'Operacje → „Pojazdy”: „Dodaj auto”, a potem przeglądy, ubezpieczenia, tankowania i koszty każdego auta z przypomnieniami o terminach.',
        },
      },
      {
        title: 'Rozliczenie aut w miesiącu',
        body: 'Na ekranie „Pojazdy” karta „Rozliczenie aut w miesiącu” pokazuje dla każdego auta koszty i ПДВ z faktur. Fakturę za kilka aut program dzieli po numerach rejestracyjnych.',
        route: '/client/vehicles',
        target: MAIN,
      },
      {
        title: 'Badania sprzętu',
        body: 'Firma → „Badania sprzętu”: terminy badań technicznych, UDT, legalizacji i przeglądów aut, maszyn i narzędzi. Dodajesz je przyciskiem „Dodaj badanie”, a program przypomina przed terminem.',
        nav: '/client/badania-sprzetu',
        navGroup: 'company',
        v2: {
          body: 'Operacje → „Badania sprzętu”: terminy badań technicznych, UDT, legalizacji i przeglądów aut, maszyn i narzędzi. Dodajesz je przyciskiem „Dodaj badanie”, a program przypomina przed terminem.',
        },
      },
    ],
  },
  {
    id: 'modul-polisy',
    title: 'Polisy firmy',
    summary: 'Polisy ubezpieczeniowe z przypomnieniami o płatnościach i końcu ochrony.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'insurance',
    area: 'fleet',
    steps: [
      {
        title: 'Moje polisy',
        body: 'Firma → „Moje polisy”: „Dodaj polisę” albo wgraj PDF polisy – MiSKa odczyta ubezpieczyciela, okres i raty i przypomni o płatnościach.',
        nav: '/client/insurance',
        navGroup: 'company',
        v2: {
          body: 'Operacje → „Moje polisy”: „Dodaj polisę” albo wgraj PDF polisy – MiSKa odczyta ubezpieczyciela, okres i raty i przypomni o płatnościach.',
        },
      },
    ],
  },
  {
    id: 'modul-karty-produktow',
    title: 'Karty produktów',
    summary: 'Wyroby z numerami seryjnymi: materiały, etapy produkcji, kontrola i gwarancja.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'product_cards',
    area: 'invoices',
    steps: [
      {
        title: 'Karty produktów',
        body: 'Produkcja → „Karty produktów”: „Nowa karta produktu” zapisuje numer seryjny, materiały, etapy i wyniki kontroli. Dla klienta wydrukujesz „Komplet dokumentów”.',
        nav: '/produkcja/karty',
        navGroup: 'production',
        v2: {
          body: 'Operacje → „Karty produktów”: „Nowa karta produktu” zapisuje numer seryjny, materiały, etapy i wyniki kontroli. Dla klienta wydrukujesz „Komplet dokumentów”.',
        },
      },
    ],
  },
  {
    id: 'modul-zestawienia',
    title: 'Zestawienia',
    summary: 'Wydatki według kategorii, sprzedaż, opłacalność projektów i koszty ogólne.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'reports',
    area: 'reports',
    steps: [
      {
        title: 'Zestawienia',
        body: '„Zestawienia” w menu: zakładki „Wydatki”, „Sprzedaż”, „Opłacalność projektów” i „Koszty ogólne na miesiąc”. Ikona „?” przy nagłówku wyjaśnia każdą tabelę.',
        nav: '/client/reports',
        v2: {
          body: '„Więcej” → Raporty → „Zestawienia”: zakładki „Wydatki”, „Sprzedaż”, „Opłacalność projektów” i „Koszty ogólne na miesiąc”. Ikona „?” przy nagłówku wyjaśnia każdą tabelę.',
        },
      },
    ],
  },
  {
    id: 'modul-whatsapp',
    title: 'Dokumenty przez WhatsApp',
    summary: 'Wysyłaj zdjęcia faktur i pytania do MiSKi z telefonu przez WhatsApp.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'whatsapp',
    steps: [
      {
        title: 'WhatsApp',
        body: '„WhatsApp” w menu: dokumenty i wiadomości przysłane przez WhatsApp. Zrób zdjęcie paragonu i wyślij MiSCe – trafi do kosztów. Numery telefonów osób z firmy dodasz w Ustawieniach.',
        nav: '/whatsapp',
        v2: {
          body: '„Więcej” → Komunikacja → „WhatsApp”: dokumenty i wiadomości przysłane przez WhatsApp. Zrób zdjęcie paragonu i wyślij MiSCe – trafi do kosztów. Numery telefonów osób z firmy dodasz w Ustawieniach.',
        },
      },
    ],
  },

  // ───────────── Tryb księgowej (biuro) ─────────────
  moduleTour({
    id: 'modul-budowy',
    title: 'Pracownicy na budowach',
    summary: 'Godziny, rachunki i zdjęcia z budowy przez WhatsApp.',
    module: 'site_workers',
    area: 'site_workers',
    menu: 'Pracownicy na budowach',
    href: '/invoices/projects/pracownicy',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Dodaj pracownika',
      'Kliknij „Dodaj pracownika”, wpisz telefon, stawkę i budowę, a potem wyślij zaproszenie na WhatsApp. Pracownik pisze do MiSKi, ile godzin przepracował, i wysyła zdjęcia. Wpisy trafiają do dziennika budowy w projekcie.',
    ],
  }),
  moduleTour({
    id: 'modul-czas-zlecen',
    title: 'Czas pracy na zleceniach',
    summary: 'Godziny na zleceniach, koszt robocizny i faktura za godziny.',
    module: 'job_time',
    menu: 'Czas pracy na zleceniach',
    href: '/czas-zlecen',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Dodaj godziny',
      'Kliknij „Dodaj godziny” i wpisz, kto pracował, ile i na którym zleceniu. Program policzy koszt robocizny i kwotę dla klienta. Zaznaczone wpisy zamienisz na fakturę.',
    ],
  }),
  moduleTour({
    id: 'modul-zlecenia',
    title: 'Zlecenia serwisowe',
    summary: 'Karta naprawy od przyjęcia do wydania, ze statusem dla klienta.',
    module: 'service_orders',
    menu: 'Zlecenia serwisowe',
    href: '/zlecenia',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Przyjmij do naprawy',
      'Kliknij „Przyjmij do naprawy”, wpisz auto albo sprzęt, usterkę i dane klienta. Na karcie zlecenia zmieniasz status, dopisujesz diagnozę, części i robociznę, a klient widzi postęp pod swoim linkiem. Na końcu wystawisz fakturę.',
    ],
  }),
  moduleTour({
    id: 'modul-historia-pojazdow',
    title: 'Historia pojazdów klientów',
    summary: 'Detailing i myjnia: każde auto klienta z historią usług i zdjęciami.',
    module: 'vehicle_history',
    menu: 'Historia pojazdów',
    href: '/historia-pojazdow',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Dodaj pojazd',
      'Kliknij „Dodaj pojazd” i wpisz numer rejestracyjny oraz klienta. Na karcie auta zapisujesz usługi, zdjęcia przed i po, uszkodzenia i gwarancje. Ramka z terminami pokaże, kogo zaprosić na następną wizytę.',
    ],
  }),
  moduleTour({
    id: 'modul-karnety',
    title: 'Karnety i pakiety usług',
    summary: 'Licznik wejść, ważność, faktura i przypomnienia.',
    module: 'passes',
    menu: 'Karnety i pakiety usług',
    href: '/karnety',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Najpierw rodzaj karnetu',
      'W zakładce „Rodzaje karnetów” kliknij „Nowy rodzaj” i podaj liczbę wejść, ważność i cenę. Potem w „Karnety klientów” kliknij „Sprzedaj karnet”. Przy każdej wizycie „Zapisz wejście” odejmuje jedno wejście.',
    ],
  }),
  moduleTour({
    id: 'modul-receptury',
    title: 'Receptury i koszt dania',
    summary: 'Koszt porcji z cen na fakturach i zużycie składników.',
    module: 'recipes',
    menu: 'Receptury i koszt dania',
    href: '/receptury',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Nowa receptura',
      'Kliknij „Nowa receptura”, wpisz nazwę dania, cenę i składniki. Program policzy koszt porcji i food cost, czyli jaką część ceny zjadają składniki. Zapisana sprzedaż dnia zdejmuje składniki z magazynu.',
    ],
  }),
  moduleTour({
    id: 'modul-najem',
    title: 'Najem lokali i media',
    summary: 'Czynsz, liczniki, faktura dla najemcy i kaucje.',
    module: 'rentals',
    menu: 'Najem lokali i rozliczanie mediów',
    href: '/najem',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Lokal, umowa, rozliczenie',
      'Zacznij od „Dodaj lokal”, potem w „Najemcy i umowy” kliknij „Nowa umowa”. W zakładce „Rozliczenie miesiąca” czynsz jest już wpisany, a media dodasz z licznika albo z faktury dostawcy. Fakturę wystawisz jednym kliknięciem.',
    ],
  }),
  moduleTour({
    id: 'modul-wypozyczalnia',
    title: 'Wypożyczalnia sprzętu',
    summary: 'Rezerwacje, umowa i protokoły, kaucje i faktura.',
    module: 'equipment_rental',
    menu: 'Wypożyczalnia sprzętu',
    href: '/wypozyczalnia',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Sprzęt i wypożyczenie',
      'W zakładce „Sprzęt” kliknij „Dodaj sprzęt” i podaj stawkę za dzień. Potem w „Wypożyczenia” kliknij „Nowe wypożyczenie”. Program pokaże wolne sztuki, wydrukuje umowę i protokół, a przy zwrocie policzy dni i kaucję.',
    ],
  }),
  moduleTour({
    id: 'modul-reklamacje',
    title: 'Gwarancje i reklamacje',
    summary: 'Rejestr reklamacji z terminem odpowiedzi i wydrukami.',
    module: 'complaints',
    menu: 'Gwarancje i reklamacje',
    href: '/reklamacje',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Operacje'],
    start: [
      'Nowa reklamacja',
      'Kliknij „Nowa reklamacja” i wpisz numer faktury, a „Uzupełnij z faktury” doda klienta i towar. Program pilnuje 14 dni na odpowiedź i przygotuje pismo do klienta.',
    ],
  }),
  moduleTour({
    id: 'modul-protokoly-robot',
    title: 'Protokoły odbioru robót',
    summary: 'Protokół z budowy, zatwierdzenie i faktura.',
    module: 'site_protocols',
    menu: 'Protokoły odbioru robót',
    href: '/invoices/protokoly-robot',
    navGroup: 'invoices',
    at: ['Sprzedaż', 'Sprzedaż'],
    start: [
      'Od protokołu do faktury',
      'Kliknij „Wystaw protokół” i wybierz projekt. Protokół wysłany przez pracownika czeka tu na zatwierdzenie, a z zatwierdzonego jednym przyciskiem „Wystaw fakturę” zrobisz fakturę.',
    ],
  }),
  moduleTour({
    id: 'modul-zamowienia',
    title: 'Zamówienia zakupu',
    summary: 'Zamówienia do dostawców, zatwierdzanie i zgodność z fakturą.',
    module: 'purchase_orders',
    area: 'documents',
    menu: 'Zamówienia zakupu',
    href: '/produkcja/zamowienia',
    navGroup: 'production',
    at: ['Produkcja', 'Operacje'],
    start: [
      'Nowe zamówienie',
      'Kliknij „Nowe zamówienie”, wpisz dostawcę i pozycje, a potem „Wyślij do zatwierdzenia”. Po dostawie program porówna zamówienie z WZ i fakturą i zaznaczy różnice na czerwono.',
    ],
  }),
  moduleTour({
    id: 'modul-niezgodnosci',
    title: 'Niezgodności i reklamacje',
    summary: 'Problemy z produkcji i dostaw ze zdjęciami, terminem i osobą odpowiedzialną.',
    module: 'nonconformities',
    menu: 'Niezgodności i reklamacje',
    href: '/produkcja/niezgodnosci',
    navGroup: 'production',
    at: ['Produkcja', 'Operacje'],
    start: [
      'Zgłoś niezgodność',
      'Kliknij „Zgłoś niezgodność”, opisz problem i dodaj zdjęcie z telefonu. Wskaż osobę odpowiedzialną i termin. Sprawy po terminie są na czerwono.',
    ],
  }),
  moduleTour({
    id: 'modul-wz-dostawcow',
    title: 'WZ od dostawców',
    summary: 'Dowody dostawy przypisane do projektu i faktury zakupu.',
    module: 'wz_received',
    area: 'documents',
    menu: 'WZ od dostawców',
    href: '/invoices/wz-od-dostawcow',
    navGroup: 'purchases',
    at: ['Zakupy i koszty', 'Koszty'],
    start: [
      'Zrób zdjęcie WZ',
      'Kliknij „Dodaj WZ” i wgraj zdjęcie albo PDF. Program odczyta dostawcę i pozycje, a Ty wskażesz projekt. Gdy przyjdzie faktura, projekt przejdzie na nią z WZ.',
    ],
  }),
  moduleTour({
    id: 'modul-karty-paliwowe',
    title: 'Karty paliwowe',
    summary: 'Tankowania z zestawienia operatora, spalanie i koszt kilometra.',
    module: 'fuel_cards',
    area: 'fleet',
    menu: 'Karty paliwowe',
    href: '/karty-paliwowe',
    navGroup: 'company',
    at: ['Firma', 'Operacje'],
    start: [
      'Wgraj zestawienie',
      'Pobierz zestawienie transakcji z kabinetu operatora kart i dodaj je przyciskiem „Wgraj zestawienie”. Tankowania trafią do historii aut, a spalanie i koszt kilometra policzą się same. Ten sam plik wgrany drugi raz niczego nie zdubluje.',
    ],
  }),
  moduleTour({
    id: 'modul-leasingi',
    title: 'Leasingi',
    summary: 'Umowy leasingowe, raty i termin wykupu.',
    module: 'leases',
    area: 'fleet',
    menu: 'Leasingi',
    href: '/client/leases',
    navGroup: 'company',
    at: ['Firma', 'Operacje'],
    start: [
      'Dodaj leasing',
      'Kliknij „Dodaj leasing” i wczytaj umowę, a program wypełni pola. Faktury od leasingodawcy przypną się same, a przed końcem umowy dostaniesz przypomnienie o wykupie.',
    ],
  }),
  {
    id: 'modul-kasa',
    title: 'Kasa fiskalna',
    summary: 'Raporty z kasy fiskalnej w VAT i księdze.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'cash_register',
    area: 'invoices',
    steps: [
      {
        title: 'Sprzedaż z kasy fiskalnej',
        body: 'Sprzedaż → „Faktury”: pod filtrami jest karta „Sprzedaż z kasy fiskalnej”. Kliknij „Wgraj raport z kasy” i dodaj zdjęcie albo PDF, a program odczyta kwoty. Możesz też wybrać „Wpisz ręcznie”. Raport liczy się w VAT i w księdze.',
        route: '/invoices',
        target: MAIN,
      },
    ],
  },
  {
    id: 'modul-umowy',
    title: 'Umowy firmy',
    summary: 'Umowy z klientami i dostawcami z terminami i przypomnieniami.',
    minutes: 1,
    mode: 'client',
    group: 'moduly',
    module: 'contracts',
    area: 'documents',
    steps: [
      {
        title: 'Umowy w jednym miejscu',
        body: 'Zakupy i koszty → „Moje dokumenty” → zakładka „Umowy”: najem, media, umowy z klientami i dostawcami, z terminami i przypomnieniami. Są tu też umowy dodane przy projektach i leasingach.',
        route: '/client/contracts',
        target: MAIN,
        v2: {
          body: '„Dokumenty” → zakładka „Umowy”: najem, media, umowy z klientami i dostawcami, z terminami i przypomnieniami. Są tu też umowy dodane przy projektach i leasingach.',
        },
      },
    ],
  },

  // ───────────── Codzienna praca: nowsze funkcje ─────────────
  {
    id: 'potwierdzenia-sald',
    title: 'Potwierdzenia sald z kontrahentami',
    summary: 'Komu wysłać pismo o saldzie i jak odpowiedzieć na taką prośbę.',
    minutes: 1,
    mode: 'client',
    group: 'codzienne',
    area: 'finance',
    steps: [
      {
        title: 'Wyślij do kontrahentów',
        body: 'Kontrahenci → „Potwierdzenia sald”. Program sam dzieli kontrahentów: komu wysłać pismo, kto ma saldo zerowe, a kogo sprawdzić z dokumentami. Zaznacz ich i kliknij „Wyślij e-mailem”.',
        route: '/ksiegowosc/potwierdzenia-sald',
        target: MAIN,
      },
      {
        title: 'Dostałem prośbę',
        body: 'Gdy kontrahent prosi o potwierdzenie, otwórz zakładkę „Dostałem prośbę”, wybierz go i wpisz kwotę z jego pisma. MiSK porówna ją z Twoim saldem i przygotuje odpowiedź z pieczątką „Zweryfikowano w programie MiSK”.',
        route: '/ksiegowosc/potwierdzenia-sald',
      },
      {
        title: 'Rejestr',
        body: 'W zakładce „Rejestr” zapisujesz odpowiedzi: „Zgodne” albo „Niezgodne”. Po 14 dniach ciszy program pokaże, komu trzeba przypomnieć.',
        route: '/ksiegowosc/potwierdzenia-sald',
      },
    ],
  },
  {
    id: 'biuro-pierwsze-kroki',
    title: 'Pierwsze kroki w panelu biura',
    summary: 'Ekran „Dziś”, lista klientów, przełączanie firm, braki dokumentów i terminy.',
    minutes: 3,
    mode: 'accountant',
    group: 'start',
    steps: [
      {
        title: 'Witaj w panelu biura',
        body: 'Pokażę Ci najważniejsze miejsca panelu księgowej. Ciemniejsze tło to część, która teraz nie jest ważna. „Zamknij” kończy samouczek – wrócisz do niego z ikony czapki w górnym pasku.',
        route: '/',
      },
      {
        title: 'Panel biura – wszyscy klienci',
        body: 'Ta grupa zbiera sprawy wszystkich klientów naraz: ekran „Dziś”, listę klientów, statusy, terminy i komunikację.',
        target: '[data-nav-group="office"]',
        v2: {
          title: 'Menu biura – wszyscy klienci',
          body: 'Ta część menu dotyczy wszystkich klientów naraz: „Dziś”, „Klienci”, „Dokumenty i wyjątki”, „Terminy”, „Komunikacja” i „Biuro”. Działy rozwijasz strzałką.',
        },
      },
      {
        title: 'Kolejka spraw',
        body: 'Ekran „Dziś” zbiera sprawy wszystkich klientów w jednej kolejce: firma, termin, kwota i przycisk z następnym krokiem. Zawęzisz ją filtrami, na przykład do jednej firmy albo osoby, a po powrocie z karty klienta filtry zostają.',
        route: '/',
        target: '[data-tour="today-queue"]',
        layout: 'v2',
      },
      {
        title: 'Ułóż pulpit po swojemu',
        body: 'Karty działają jak widżety w telefonie. Tym przyciskiem zmienisz ich kolejność i ukryjesz te, których nie potrzebujesz. Strzałka na górnej krawędzi karty ją zwija.',
        route: '/',
        target: '[data-tour="uloz-pulpit"]',
      },
      {
        title: 'Przełącznik firm',
        body: 'Tutaj wybierasz firmę klienta, w której chcesz pracować: faktury, koszty, księgi i rozliczenie miesiąca dotyczą wtedy tej firmy.',
        target: '[data-tour="company-switcher"]',
        v2: {
          body: 'Tutaj wybierasz firmę klienta, w której chcesz pracować. Jej faktury, koszty, księgi i rozliczenie miesiąca są w menu niżej, pod nagłówkiem „Wybrany klient”. Kolejka na ekranie „Dziś” dalej obejmuje wszystkich.',
        },
      },
      {
        title: 'Moi klienci',
        body: 'Lista firm z kafelkami. Kliknięcie kafelka przełącza na tę firmę. Nowego klienta dodasz tutaj albo zaprosisz go linkiem.',
        nav: '/companies',
        navGroup: 'office',
        v2: {
          title: 'Lista klientów',
          body: '„Klienci” → „Lista klientów”: firmy z kafelkami. Kliknięcie kafelka przełącza na tę firmę. Nowego klienta dodasz tutaj albo zaprosisz go linkiem.',
        },
      },
      {
        title: 'Wiadomości',
        body: 'Sprawy od klientów ze statusem („Nowa”, „W toku”, „Załatwiona”) i licznikiem czasu oczekiwania.',
        nav: '/messages',
        navGroup: 'office',
        v2: {
          body: '„Komunikacja” → „Wiadomości”: sprawy od klientów ze statusem („Nowa”, „W toku”, „Załatwiona”) i licznikiem czasu oczekiwania.',
        },
      },
      {
        title: 'Pomyłka? „Cofnij ruch”',
        body: 'Kliknij swoje inicjały w prawym górnym rogu i wybierz „Cofnij ruch”. Zobaczysz listę swoich ostatnich zmian i przywrócisz dane sprzed zmiany. Wystawionej faktury i wysyłki do urzędu tak nie cofniesz.',
        target: ':has(> [data-tour="account-menu"])',
      },
      {
        title: 'Prawy przycisk myszy',
        body: 'Na komputerze kliknij prawym przyciskiem fakturę albo inny wiersz listy: zobaczysz, co można z nim zrobić. Na lewym menu ukryjesz w ten sposób pozycje, których nie używasz, i pokażesz je z powrotem. Zwykłe menu przeglądarki otwiera Shift + prawy przycisk.',
      },
      {
        title: 'Klasyczny układ jednym kliknięciem',
        body: 'Wolisz poprzednie menu? Kliknij swoje imię w prawym górnym rogu i wybierz „Klasyczny układ”. Dane i ustawienia zostają bez zmian, a do nowego układu wrócisz w tym samym miejscu.',
        target: ':has(> [data-tour="account-menu"])',
        layout: 'v2',
      },
      {
        title: 'Samouczki zawsze pod ręką',
        body: 'Ikona czapki w górnym pasku otwiera listę samouczków (na telefonie: „Samouczki” w menu pod Twoimi inicjałami). Przełącz się na Tryb użytkownika, żeby zobaczyć samouczki klienta (faktura, dokumenty).',
        target: '[data-tour="tour-button"]',
      },
    ],
  },
  {
    id: 'biuro-nowy-klient',
    title: 'Dodaj firmę klienta i zaproś właściciela',
    summary: 'Nowy klient z kodem firmy, zaproszenie dla właściciela i wszystko od razu gotowe do pracy.',
    minutes: 1,
    mode: 'accountant',
    group: 'start',
    steps: [
      {
        title: 'Dodaj firmę',
        body: 'Na liście klientów kliknij „Dodaj firmę”, wpisz kod ЄДРПОУ albo РНОКПП i nazwę. Jesteś w tej firmie księgową, a właścicielem jest klient.',
        route: '/companies',
        target: MAIN,
      },
      {
        title: 'Zaproś właściciela',
        body: 'W tym samym oknie wpiszesz e-mail albo telefon klienta i wyślesz mu link do założenia konta. Nie musisz tego robić: firmę poprowadzisz także wtedy, gdy klient nigdy nie założy konta.',
        route: '/companies',
      },
    ],
  },
  {
    id: 'biuro-podatki',
    title: 'Wyślij podatki klientowi',
    summary: 'Kwoty ПДВ, єдиного податку, ПДФО i ЄСВ dla klienta z terminem i rachunkiem.',
    minutes: 1,
    mode: 'accountant',
    group: 'codzienne',
    steps: [
      {
        title: 'Wyślij podatki klientowi',
        body: 'Wybierz firmę klienta i otwórz „Wyślij podatki klientowi”. Wgraj PDF z informacją podatkową albo wpisz kwoty. Klient od razu zobaczy, ile, na kiedy i na jaki rachunek zapłacić.',
        route: '/tax-obligations',
        target: MAIN,
      },
      {
        title: 'Wszyscy klienci naraz',
        body: 'Panel biura → „Klienci” → „Podatki do wysłania”: tu widzisz wszystkich klientów naraz i komu jeszcze nie wysłano kwot.',
        nav: '/tax-obligations/klienci',
        navGroup: 'office',
        v2: {
          body: '„Terminy” → „Składki i podatki klientów”: tu widzisz wszystkich klientów naraz i komu jeszcze nie wysłano kwot.',
        },
      },
    ],
  },
  {
    id: 'biuro-potwierdzenia-sald',
    title: 'Potwierdzenia sald z kontrahentami',
    summary: 'Komu wysłać pismo o saldzie i jak odpowiedzieć na taką prośbę.',
    minutes: 1,
    mode: 'accountant',
    group: 'codzienne',
    steps: [
      {
        title: 'Wyślij do kontrahentów',
        body: 'Wybierz firmę klienta i otwórz „Potwierdzenia sald”. Program sam dzieli kontrahentów: komu wysłać pismo, kto ma saldo zerowe, a kogo sprawdzić z dokumentami. Zaznacz ich i kliknij „Wyślij e-mailem”.',
        route: '/ksiegowosc/potwierdzenia-sald',
        target: MAIN,
      },
      {
        title: 'Dostałem prośbę',
        body: 'Gdy kontrahent prosi o potwierdzenie, otwórz zakładkę „Dostałem prośbę”, wybierz go i wpisz kwotę z jego pisma. MiSK porówna ją z Twoim saldem i przygotuje odpowiedź z pieczątką „Zweryfikowano w programie MiSK”.',
        route: '/ksiegowosc/potwierdzenia-sald',
      },
      {
        title: 'Rejestr',
        body: 'W zakładce „Rejestr” zapisujesz odpowiedzi: „Zgodne” albo „Niezgodne”. Po 14 dniach ciszy program pokaże, komu trzeba przypomnieć.',
        route: '/ksiegowosc/potwierdzenia-sald',
      },
    ],
  },
  {
    id: 'biuro-aml',
    title: 'AML: karty klientów',
    summary: 'Karta AML każdego klienta i terminy ich odnowienia.',
    minutes: 2,
    mode: 'accountant',
    group: 'codzienne',
    steps: [
      {
        title: 'AML w menu',
        body: 'Panel biura → „AML (pranie pieniędzy)”: obowiązki biura rachunkowego z ustawy o przeciwdziałaniu praniu pieniędzy.',
        nav: '/biuro/aml',
        navGroup: 'office',
        v2: {
          body: '„Biuro” → „AML (pranie pieniędzy)”: obowiązki biura rachunkowego z ustawy o przeciwdziałaniu praniu pieniędzy.',
        },
      },
      {
        title: 'Karta AML klienta',
        body: 'Kafelki pokazują, komu brakuje karty i co trzeba odnowić. W „Karta AML” wpisujesz dane i ocenę ryzyka. O zbliżającym się terminie odnowienia karty dostaniesz powiadomienie.',
        route: '/biuro/aml',
        target: MAIN,
      },
      {
        title: 'Procedura i szkolenia',
        body: 'W zakładce „Procedura i szkolenia” jest gotowa procedura biura do zatwierdzenia i wydruku. Gdy zmienią się przepisy, program pokaże, co było i co jest, i przygotuje nową wersję.',
        route: '/biuro/aml',
      },
    ],
  },
]

/** Czy moduł jest włączony w firmie wg kontekstu. Dopóki nie wiadomo: zwykłe moduły tak, włączane na życzenie nie. */
export function tourModuleOn(ctx: TourContext, module: ModuleKey): boolean {
  const v = ctx.modules?.[module]
  if (OPT_IN_MODULES.includes(module)) return v === true
  return v !== false
}

function areaOn(ctx: TourContext, area: ViewArea | undefined): boolean {
  if (!area || !ctx.view) return true
  return ctx.view[area] !== false
}

/** Samouczki dostępne dla osoby w tej firmie i tym trybie. */
export function availableTours(ctx: TourContext): TourDef[] {
  // Samouczki konta prywatnego: na /prywatne w obu trybach, a w firmie na liście Trybu użytkownika
  const modeOn = (t: TourDef) =>
    ctx.personal
      ? t.group === 'prywatne' && (t.mode === 'private' || t.mode === ctx.mode)
      : t.mode === ctx.mode || (t.mode === 'private' && ctx.mode === 'client')
  return TOURS.filter(t => modeOn(t) && (!t.module || tourModuleOn(ctx, t.module)) && areaOn(ctx, t.area))
}

/** Kroki samouczka po odrzuceniu tych, które dotyczą wyłączonych modułów albo niewidocznych obszarów. */
export function tourSteps(tour: TourDef, ctx: TourContext): TourStep[] {
  return stepsForLayout(tour, !!ctx.workspaceV2).filter(
    s => (!s.module || tourModuleOn(ctx, s.module)) && areaOn(ctx, s.area),
  )
}

/** Kroki w wybranym układzie programu, z tekstami i miejscami tego układu. */
export function stepsForLayout(tour: TourDef, workspaceV2: boolean): TourStep[] {
  return tour.steps
    .filter(s => !s.layout || s.layout === (workspaceV2 ? 'v2' : 'classic'))
    .map(({ v2, ...s }) => (workspaceV2 && v2 ? { ...s, ...v2 } : s))
}

/** Samouczki modułów włączonych w firmie (krok „Moduły dopasowane do Twojej firmy”). */
export function moduleTours(ctx: TourContext): TourDef[] {
  return availableTours(ctx).filter(t => t.group === 'moduly')
}

export function tourById(id: string): TourDef | undefined {
  return TOURS.find(t => t.id === id)
}
