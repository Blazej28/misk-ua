import { PERSONAL_PLANS, PLAN_INFO } from '@/lib/personal/plans'
import { COMPANY, companyRegistryLines } from '@/lib/company/info'
import { businessPricingText } from '@/lib/pricing/business'
import { PRICES_VISIBLE, PRICING_PHONE } from '@/lib/pricing/visibility'

/**
 * Wiedza czatu MiSKA dla odwiedzających (niezalogowanych gości na stronie).
 *
 * To JEDYNE źródło, z którego czat odpowiada: treść strony, opis funkcji, pakiety i cennik.
 * Czat nie ma dostępu do bazy klientów, faktur ani żadnych danych firm.
 * Każda sekcja ma identyfikator, który model podaje jako źródło odpowiedzi,
 * a okienko pokazuje gościowi tytuł i link do strony, z której pochodzi informacja.
 *
 * Aktualizuj razem ze stroną logowania, stroną główną (/welcome), stroną /o-nas (lib/company/info.ts) i cennikiem (lib/personal/plans.ts).
 */
export interface KnowledgeSection {
  id: string
  title: string
  /** strona, na której gość znajdzie tę informację (link w źródłach) */
  url: string | null
  text: string
}

function plansText(): string {
  const lines = PERSONAL_PLANS.map(p => {
    const info = PLAN_INFO[p]
    const price = info.price === 0 ? 'bezpłatnie' : `${info.price} zł brutto za rok rozliczeniowy`
    return `- Pakiet „${info.name}”: ${price}. ${info.questions} pytań do MiSKI w roku${info.accountantAnswers ? `, ${info.accountantAnswers} pisemne odpowiedzi księgowej (człowieka)` : ''}. Zawiera: ${info.features.join('; ')}.`
  })
  return [
    'Pakiety konta prywatnego (dla osób prywatnych rozliczających własny PIT, np. PIT-37, PIT-36, PIT-38, PIT-28). Ceny brutto za cały rok rozliczeniowy, płatne raz w roku:',
    ...lines,
    'Pakiet płatny działa do końca okresu ważności, potem konto wraca do bezpłatnego pakietu Start. Płatności online jeszcze nie ma: wybrany pakiet zamawia się w aplikacji przyciskiem przy pakiecie, a po wpłacie administrator go włącza.',
    'To samo pytanie zadane ponownie dostaje zapisaną odpowiedź i nie zużywa limitu. Dodatkowo obowiązuje limit 25 pytań dziennie.',
  ].join('\n')
}

function companyText(): string {
  const registry = companyRegistryLines()
  return [
    `Program MiSKA tworzy i rozwija ${COMPANY.name}, polski software house realizujący projekty w całej Europie: aplikacje webowe i mobilne, sklepy eCommerce, strony internetowe, systemy CRM, rozwiązania AI (odczyt faktur i umów, chatboty na danych firmy, klasyfikacja zgłoszeń, automatyczne raporty) oraz utrzymanie i modernizację istniejących systemów.`,
    `Telefon w sprawie pytań o program i wdrożenia: ${COMPANY.phone} (można zadzwonić albo napisać na WhatsApp).`,
    `Własny produkt firmy: aplikacja vtask (${COMPANY.appUrl}), marketplace pracy tymczasowej łączący firmy szukające ludzi do pracy na dziś z osobami gotowymi ją podjąć.`,
    `Drugi własny produkt: Fikumiku (https://fikumiku.studio), serwis dla rodziców, w którym AI rysuje kolorowanki z pomysłów dziecka, książeczki i bajki do druku, kolorowanki ze zdjęć i activity booki.`,
    `Zarząd: ${COMPANY.board.map(m => `${m.name} (${m.role})`).join('; ')}.`,
    registry.length
      ? `Dane rejestrowe: ${registry.join('; ')}.`
      : 'Adresu, NIP, REGON ani KRS spółki nie ma w tym opisie: jeśli gość o nie pyta, poproś o kontakt telefoniczny lub zostawienie kontaktu w czacie.',
    'Więcej na stronie „O nas” (/o-nas).',
  ].join('\n')
}

export const VISITOR_KNOWLEDGE: KnowledgeSection[] = [
  {
    id: 'o-programie',
    title: 'Czym jest MiSKA',
    url: '/welcome',
    text: `MiSKA (Moja Interaktywna Super Księgowa AI, strona mojasuperksiegowa.pl) to program księgowy online z asystentem AI, łączący firmę z jej księgową lub biurem rachunkowym.
Najważniejsze: faktury z KSeF same trafiają do biura (pobieramy sprzedaż i zakupy codziennie, bez wysyłania plików); dokumenty i rozliczenia w jednym miejscu (widać, czego brakuje w danym miesiącu i co jest zaksięgowane); kontakt z księgową bez maili, także przez WhatsApp.
AI rozpoznaje dokumenty (faktury, paragony), podpowiada, a księgowa zatwierdza. AI nie księguje samodzielnie: każda ważna czynność wymaga zatwierdzenia księgowej.
Program obsługuje wiele firm i wielu użytkowników z uprawnieniami. Działa w przeglądarce na komputerze i telefonie. Integracja z KSeF 2.0, JPK_V7, szyfrowane połączenie.`,
  },
  {
    id: 'faktury-ksef',
    title: 'Faktury i KSeF',
    url: '/welcome',
    text: `Faktury: wystawianie faktur do KSeF (Krajowy System e-Faktur), korekty, faktury zaliczkowe, proformy, faktury cykliczne, faktury dwujęzyczne, serie numeracji, wezwanie do zapłaty z odsetkami z karty faktury, wysyłka faktury e-mailem i link do faktury dla kontrahenta.
KSeF: codzienne automatyczne pobieranie faktur sprzedaży i zakupu z KSeF dla wszystkich klientów biura, przegląd, kategorie kosztów, akceptacja. Firma, która wystawia faktury w innym programie (np. w innym programie do fakturowania lub w aplikacji banku), nie musi niczego wysyłać: biuro pobiera jej faktury z KSeF. Firma bez własnego programu może wystawiać faktury w MiSKA.
Do pobierania faktur z KSeF firma nadaje w KSeF uprawnienie osobie wskazanej przez biuro (identyfikator PESEL, dokładne dane i instrukcja są w programie).`,
  },
  {
    id: 'sprzedaz',
    title: 'Sprzedaż: oferty, cennik, magazyn, projekty',
    url: null,
    text: `Oferty dla klientów z pozycjami z cennika, także „oferta z zapytania (AI)”: wklejasz e-mail klienta albo dodajesz załącznik (PDF, zdjęcie, Word, Excel), a AI przygotowuje szkic oferty z Twojego cennika. Z oferty: wydruk/PDF i wystawienie faktury.
Cennik usług i produktów (można wkleić z Excela), magazyn z towarami, projekty (przypisywanie przychodów i kosztów do projektów, opłacalność projektów), zestawienia przychodów i kosztów według kategorii.`,
  },
  {
    id: 'dokumenty-bank',
    title: 'Dokumenty, wyciągi bankowe i podatki',
    url: null,
    text: `Klient dodaje dokumenty kosztowe dla księgowej (także zdjęcia paragonów), widzi brakujące dokumenty w miesiącu. AI odczytuje faktury, wyciągi, umowy i protokoły.
Wyciągi bankowe: import (także z PDF), dopasowanie płatności do faktur. Rejestry VAT i JPK_V7M / JPK_V7K, VAT-UE, VAT-27, ulga na złe długi.
Podatki i ZUS: księgowa przekazuje klientowi kwoty do zapłaty i terminy; kalendarz terminów podatkowych.`,
  },
  {
    id: 'ksiegowosc',
    title: 'Księgowość: KPiR, ryczałt, pełna księgowość',
    url: null,
    text: `KPiR i ewidencja ryczałtu tworzone automatycznie z faktur, KSeF, dokumentów, list płac i amortyzacji; zaliczki PIT (skala, liniowy, ryczałt; miesięcznie lub kwartalnie), ZUS właściciela i składka zdrowotna.
Środki trwałe i wartości niematerialne: plany amortyzacji. Roczne zeznania PIT-36, PIT-36L, PIT-28, PIT-37, PIT-38 (wysyłka w e-Urzędzie Skarbowym).
Pełna księgowość dla spółek: plan kont, dziennik, dekretacja automatyczna, rozrachunki i windykacja, bilans, rachunek zysków i strat, CIT (także estoński), zamknięcie roku.
Część plików (JPK_PKPIR, JPK_EWP, JPK_KR_PD, e-Sprawozdania) jest w przygotowaniu lub w wersji roboczej: dane są w programie, wysyłka odbywa się poza nim.`,
  },
  {
    id: 'kadry',
    title: 'Kadry i płace',
    url: null,
    text: `Kadry i płace: pracownicy, umowy (o pracę, zlecenia, o dzieło), listy obecności i rachunki, nieobecności, listy płac ze składkami ZUS i zaliczkami PIT, PIT-11, PIT-4R, PIT-8AR, dokumenty kadrowe, badania lekarskie. W kartotece pracownika są dokumenty dodatkowe z datą ważności i przypomnieniem przed wygaśnięciem: badania lekarskie, wysokościowe i psychotechniczne, uprawnienia (SEP, UDT), certyfikaty, szkolenia BHP, dyplomy, karta pobytu i zezwolenie na pracę. Kartoteki i umowy pracowników przechowujemy tak długo, jak wymagają tego przepisy (dokumentacja pracownicza co najmniej 10 lat), także po zakończeniu współpracy, bez automatycznego usuwania.`,
  },
  {
    id: 'whatsapp-ai',
    title: 'WhatsApp i asystentka MiSKA AI',
    url: '/welcome',
    text: `WhatsApp: zdjęcia paragonów, polisy, dokumenty kadrowe, sprawy pracowników i protokoły wysłane na WhatsApp trafiają od razu do systemu; przez WhatsApp można też zadać pytanie MiSKI.
Asystentka MiSKA w programie odpowiada na pytania o dane własnej firmy (sprzedaż, koszty, podatki, terminy) i o obsługę programu. Widzi tylko dane firmy, do której użytkownik ma dostęp, w zakresie jego roli.
Program działa po polsku, angielsku, niemiecku i rosyjsku (przełącznik języka na stronie logowania).`,
  },
  {
    id: 'dla-biur',
    title: 'Dla biur rachunkowych',
    url: '/welcome',
    text: `Panel księgowej: wszyscy klienci biura w jednym miejscu, to, co wymaga uwagi (faktury z KSeF do przejrzenia, nowe dokumenty, zmiany po zamknięciu miesiąca), rozliczenie i zamknięcie miesiąca, kalendarz terminów wszystkich klientów, wiadomości z klientami, link zapraszający klientów do rejestracji.
Biuro decyduje, które moduły włączyć danemu klientowi.`,
  },
  {
    id: 'konto-prywatne',
    title: 'Konto prywatne (PIT osoby prywatnej)',
    url: null,
    text: `Konto prywatne służy do rozliczenia własnych podatków osoby prywatnej: kalkulator PIT-37, PIT-36, PIT-38, PIT-28, odczyt PIT-11 przez AI, historia zeznań, porównanie rozliczenia wspólnie z małżonkiem lub osobno, ulgi. MiSKA działa tu jako doradczyni podatkowa z limitem pytań zależnym od pakietu.
Po zalogowaniu między kontem firmy a kontem prywatnym przełącza się przełącznikiem „Firma / Prywatne”.`,
  },
  ...(PRICES_VISIBLE
    ? [
        {
          id: 'cennik-prywatne',
          title: 'Cennik pakietów konta prywatnego',
          url: null,
          text: plansText(),
        },
        {
          id: 'cennik-firmy',
          title: 'Ceny dla firm i biur rachunkowych',
          url: '/welcome#cennik',
          text: `${businessPricingText()}
Cennik jest na stronie głównej w sekcji „Cennik” (zakładki Dla firm, Dla biur rachunkowych, Prywatnie). Wycena indywidualna: telefon ${COMPANY.phone} albo zostaw kontakt w czacie.`,
        },
      ]
    : [
        {
          id: 'ceny',
          title: 'Ceny',
          url: '/welcome#cennik',
          text: `Cenę programu MiSKA ustalamy indywidualnie: dla firm, biur rachunkowych i osób prywatnych. Zależy od wielkości firmy, liczby dokumentów i potrzebnych modułów. Nie ma publicznego cennika ani stałych kwot pakietów.
Żeby poznać cenę, zadzwoń albo napisz na WhatsApp: ${PRICING_PHONE}, albo zostaw kontakt w czacie, a odezwiemy się z propozycją.`,
        },
      ]),
  {
    id: 'jak-zaczac',
    title: 'Jak zacząć',
    url: '/register',
    text: `Rejestracja firmy: na stronie /register (przycisk „Zarejestruj firmę” na stronie logowania). Podajesz NIP, a dane firmy uzupełniają się z rejestrów (GUS, VAT). Formę prawną i opodatkowania możesz zostawić „Nie ustawiono”, księgowa uzupełni.
Jeśli dostałeś link zapraszający od swojej księgowej, zarejestruj się z tego linku: księgowa od razu zostanie Twoją księgową w programie.
Logowanie: strona /login, adres e-mail i hasło. Zapomniane hasło: link „Nie pamiętasz hasła?” na stronie logowania.`,
  },
  {
    id: 'bezpieczenstwo',
    title: 'Bezpieczeństwo i prywatność',
    url: '/polityka-prywatnosci',
    text: `Dane są przechowywane w szyfrowanej bazie, dostęp tylko z serwera aplikacji. Połączenie jest szyfrowane.
AI: korzystamy wyłącznie z płatnych usług AI, które nie trenują modeli na danych klientów, z ustawieniem „Zero Data Retention” (dostawca usuwa treść zaraz po odpowiedzi). Numer PESEL jest ukrywany, zanim tekst trafi do AI. AI nie podejmuje decyzji wywołujących skutki prawne.
Szczegóły: polityka prywatności (/polityka-prywatnosci). Zasady korzystania: regulamin (/regulamin). Firmy i biura dostają umowę powierzenia przetwarzania danych (/umowa-powierzenia), zawieraną razem z akceptacją regulaminu. Administratorem danych kont jest V TASK sp. z o.o.; inspektora ochrony danych nie wyznaczono, bo nie ma takiego obowiązku.`,
  },
  {
    id: 'o-firmie',
    title: `O nas: ${COMPANY.name}`,
    url: '/o-nas',
    text: companyText(),
  },
  {
    id: 'kontakt',
    title: 'Kontakt',
    url: '/o-nas',
    text: `Najszybszy kontakt: zadzwoń albo napisz na WhatsApp pod ${COMPANY.phone} (pytania o program i wdrożenia) albo zostaw w tym czacie telefon lub e-mail (przycisk „Zostaw kontakt”), odezwiemy się w godzinach pracy: poniedziałek–piątek, 8:00–16:00. Po godzinach zapisujemy kontakt i oddzwaniamy następnego dnia roboczego.`,
  },
]

export const KNOWLEDGE_BY_ID: Record<string, KnowledgeSection> = Object.fromEntries(VISITOR_KNOWLEDGE.map(s => [s.id, s]))
