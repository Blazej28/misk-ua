/**
 * Które trasy /api/* są dostępne bez zalogowania.
 *
 * Wszystko spoza tej listy wymaga ważnego ciasteczka sesji (sprawdza proxy.ts).
 * Trasy z listy mają własne zabezpieczenie: sekret (cron),
 * podpis Meta (webhook WhatsApp), losowy token w adresie (faktura publiczna, zaproszenie,
 * link KSeF) albo służą do logowania i rejestracji.
 */

type Rule = { methods: string[] | '*'; pattern: RegExp; why: string }

const PUBLIC_API: Rule[] = [
  { methods: ['POST'], pattern: /^\/api\/auth\/login$/, why: 'logowanie' },
  { methods: ['POST'], pattern: /^\/api\/auth\/logout$/, why: 'wylogowanie' },
  { methods: ['POST'], pattern: /^\/api\/auth\/register$/, why: 'rejestracja' },
  { methods: ['GET'], pattern: /^\/api\/auth\/session$/, why: 'sprawdzenie sesji (sama zwraca 401)' },
  {
    methods: ['GET'],
    pattern: /^\/api\/auth\/wa-register$/,
    why: 'link rejestracji z WhatsAppa MiSKi (zaszyfrowany token numeru)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/auth\/password-reset$/,
    why: '„Nie pamiętasz hasła?”: kod na e-mail konta (limity na adres i IP, 5 prób na kod)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/auth\/check-nip$/,
    why: 'formularz rejestracji: czy firma o tym NIP jest już w MiSK (tylko tak/nie, nic nie wysyła, limit na IP)',
  },
  { methods: ['GET'], pattern: /^\/api\/company-by-nip$/, why: 'formularz rejestracji (dane z GUS/VAT)' },
  {
    methods: ['GET'],
    pattern: /^\/api\/mf-wzory\/(wzor|xml\/schematy)\/[\w./\-()%]+$/,
    why: 'publiczne wzory e-deklaracji MF z crd.gov.pl (tylko odczyt, tylko ścieżki wzorów)',
  },
  { methods: ['GET'], pattern: /^\/api\/referral\/[^/]+$/, why: 'kod polecający w rejestracji' },
  {
    methods: ['GET'],
    pattern: /^\/api\/polecenie\/[^/]+$/,
    why: 'link polecający /p/KOD: kto poleca (imię, biuro) w formularzu rejestracji; POST (przypięcie firmy) wymaga sesji',
  },
  { methods: ['GET'], pattern: /^\/api\/join\/[^/]+$/, why: 'podgląd zaproszenia po tokenie' },
  {
    methods: ['GET'],
    pattern: /^\/api\/join-klient\/[^/]+$/,
    why: 'podgląd zaproszenia właściciela (Panel Bomba) po tokenie',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/public\/season-theme$/,
    why: 'motyw sezonowy (Święta/Wielkanoc…) – też na stronie logowania; zwraca tylko tryb wybrany w /nimda/motywy',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/public\/glos-samouczka\/[0-9a-f]{16}$/,
    why: 'gotowe nagranie MiSKi do samouczka (też na /samouczki bez logowania); tylko teksty z programu, nic nie generuje',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/public\/ruch$/,
    why: 'statystyka wejść na stronę bez cookies (raport „Wejścia i rejestracje” w superadminie); limit na IP, bez danych osobowych',
  },
  { methods: ['GET'], pattern: /^\/api\/public\/invoices\/[^/]+(\/xml)?$/, why: 'faktura udostępniona linkiem' },
  {
    methods: ['GET'],
    pattern: /^\/api\/public\/invoices\/[^/]+\/attachments\/[^/]+$/,
    why: 'protokół dołączony do faktury udostępnionej linkiem',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/agencja-pracy\/[a-z0-9-]{3,40}$/,
    why: 'strona agencji pracy: ogłoszenia i zgłoszenie kandydata albo firmy (tylko opublikowana strona, włączony fragment do wklejenia albo klucz strony, limit na IP)',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/public\/email-signature-logo\/[^/]+$/,
    why: 'logo w stopce maila (program pocztowy adresata, losowy token)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/contract-sign\/[^/]+$/,
    why: 'umowa do podpisu Profilem Zaufanym dla pracownika (losowy token, ważny 14 dni)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/insurance-history\/[^/]+$/,
    why: 'historia ubezpieczeń od pracownika (losowy token, ważny 30 dni)',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/protokolant\/zaproszenie\/[^/]+$/,
    why: 'podgląd zaproszenia protokolanta po tokenie',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/protokolant\/zaproszenie-firmy\/[^/]+$/,
    why: 'podgląd prośby zleceniodawcy „Zostań protokolantem firmy” po tokenie (sama zwraca firmy tylko zalogowanemu)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/whatsapp\/meta-webhook$/,
    why: 'Meta WhatsApp (hub.verify_token przy GET, podpis X-Hub-Signature-256 przy POST)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/email\/inbound$/,
    why: 'Resend: maile z fakturami na adres firmy (podpis Svix, RESEND_INBOUND_WEBHOOK_SECRET)',
  },
  { methods: ['GET'], pattern: /^\/api\/cron\/[a-z0-9-]+$/, why: 'Vercel Cron (CRON_SECRET)' },
  {
    methods: ['GET'],
    pattern: /^\/api\/public\/misk-stats$/,
    why: 'liczby wersji (firmy, osoby, polecenia) dla panelu superadmina „Kraje” w innej wersji MiSK; tylko z sekretem MISK_STATS_TOKEN, bez danych osobowych',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/enable-banking\/callback$/,
    why: 'powrót z banku (Enable Banking): trasa sama sprawdza sesję i przekierowuje do logowania; jednorazowy state ważny 1 h, przypięty do osoby',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/payu\/notify\/[A-Za-z0-9_-]{24,64}$/,
    why: 'PayU: powiadomienie o gotowym raporcie transakcji (losowy token firmy w adresie; raport i tak pobieramy z PayU z kluczem MD5)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/couriers\/webhook\/inpost\/[0-9a-f]{20,64}$/,
    why: 'webhook statusów InPost (losowy klucz konta w adresie; status i tak pobieramy z API InPost)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/przechowalnia\/[0-9a-f]{20,64}$/,
    why: 'link klienta przechowalni opon: status kompletów i prośba o termin (losowy token klienta, najwyżej 3 otwarte prośby)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/wizyty\/[0-9a-f]{20,64}$/,
    why: 'link klienta do wizyty: wybór, zmiana lub odwołanie terminu (losowy token propozycji albo wizyty)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/zlecenia\/[0-9a-f]{32}$/,
    why: 'link klienta do zlecenia serwisowego: status naprawy i zgoda na koszt (losowy token zlecenia, bez danych osobowych)',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/public\/narzedzia\/[0-9a-f]{24}$/,
    why: 'strona po zeskanowaniu kodu QR narzędzia: obcy widzi tylko właściciela i kontakt, szczegóły i ruchy tylko zalogowani z firmy (sprawdza trasa)',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/public\/narzedzia\/[0-9a-f]{24}\/logo$/,
    why: 'logo firmy-właściciela na stronie po skanie kodu QR narzędzia (dla znalazcy)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/public\/narzedzia\/[0-9a-f]{24}\/photos$/,
    why: 'zdjęcia po skanie kodu QR narzędzia: bez logowania tylko, gdy firma pozwala „Każdy, kto ma kod” (sprawdza trasa)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/public\/narzedzia\/formularz\/[0-9a-f]{40}$/,
    why: 'wpis ze starego formularza Google (skrypt w arkuszu): tajny 40-znakowy adres firmy, sprawdza trasa',
  },
  { methods: ['GET'], pattern: /^\/api\/ksef\/auth\/session\/[^/]+$/, why: 'link KSeF dla klienta (token sesji)' },
  {
    methods: ['POST'],
    pattern: /^\/api\/ksef\/auth\/link\/[^/]+$/,
    why: 'link KSeF dla klienta: „Połącz z KSeF” (token sesji)',
  },
  {
    methods: ['GET'],
    pattern: /^\/api\/i18n\/dict$/,
    why: 'słownik języka programu (same napisy programu, także na stronie logowania)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/i18n\/translate$/,
    why: 'tłumaczenie napisów programu (tylko z katalogu, bez danych firm)',
  },
  { methods: ['GET'], pattern: /^\/api\/i18n\/prefill$/, why: 'jednorazowy klucz (skrót w system_settings)' },
  {
    methods: ['GET', 'POST'],
    pattern: /^\/api\/visitor-chat$/,
    why: 'czat MiSKA dla gości strony (tylko wiedza o programie, limit na IP)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/visitor-chat\/lead$/,
    why: 'kontakt zostawiony w czacie dla gości (limit na IP)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/security\/csp-report$/,
    why: 'zgłoszenia naruszeń polityki treści (CSP) z przeglądarki; tylko zapis do logu, limit na IP',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/demo\/start$/,
    why: '„Wypróbuj demo”: zapis leada i konto demo (limit na IP)',
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/demo\/guest$/,
    why: 'demo bez rejestracji: anonimowe konto demo z kopią firmy demo, kontakt dobrowolny (limit na IP)',
  },
]

export function isPublicApi(method: string, pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const m = method.toUpperCase()
  return PUBLIC_API.some(
    r =>
      r.pattern.test(path) &&
      (r.methods === '*' || r.methods.includes(m) || (m === 'HEAD' && r.methods.includes('GET'))),
  )
}

export const PUBLIC_API_RULES = PUBLIC_API
