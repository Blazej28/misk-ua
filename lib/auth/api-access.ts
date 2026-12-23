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
  { methods: ['POST'], pattern: /^\/api\/auth\/check-nip$/, why: 'rejestracja: czy firma o tym kodzie już jest (limit 20/h na IP, bez nazwy firmy)' },
  { methods: ['GET'], pattern: /^\/api\/auth\/session$/, why: 'sprawdzenie sesji (sama zwraca 401)' },
  { methods: ['POST'], pattern: /^\/api\/auth\/password-reset$/, why: '„Nie pamiętasz hasła?”: kod na e-mail konta (limity na adres i IP, 5 prób na kod)' },
  { methods: ['GET'], pattern: /^\/api\/company-by-nip$/, why: 'formularz rejestracji (dane z GUS/VAT)' },
  { methods: ['GET'], pattern: /^\/api\/referral\/[^/]+$/, why: 'kod polecający w rejestracji' },
  { methods: ['GET'], pattern: /^\/api\/join\/[^/]+$/, why: 'podgląd zaproszenia po tokenie' },
  { methods: ['GET'], pattern: /^\/api\/public\/invoices\/[^/]+(\/xml)?$/, why: 'faktura udostępniona linkiem' },
  { methods: ['GET'], pattern: /^\/api\/public\/invoices\/[^/]+\/attachments\/[^/]+$/, why: 'protokół dołączony do faktury udostępnionej linkiem' },
  { methods: ['GET'], pattern: /^\/api\/public\/email-signature-logo\/[^/]+$/, why: 'logo w stopce maila (program pocztowy adresata, losowy token)' },
  { methods: ['GET', 'POST'], pattern: /^\/api\/public\/contract-sign\/[^/]+$/, why: 'umowa do podpisu Profilem Zaufanym dla pracownika (losowy token, ważny 14 dni)' },
  { methods: ['GET', 'POST'], pattern: /^\/api\/public\/insurance-history\/[^/]+$/, why: 'historia ubezpieczeń od pracownika (losowy token, ważny 30 dni)' },
  { methods: ['GET'], pattern: /^\/api\/protokolant\/zaproszenie\/[^/]+$/, why: 'podgląd zaproszenia protokolanta po tokenie' },
  { methods: ['GET'], pattern: /^\/api\/protokolant\/zaproszenie-firmy\/[^/]+$/, why: 'podgląd prośby zleceniodawcy „Zostań protokolantem firmy” po tokenie (sama zwraca firmy tylko zalogowanemu)' },
  { methods: ['GET', 'POST'], pattern: /^\/api\/whatsapp\/meta-webhook$/, why: 'Meta WhatsApp (hub.verify_token przy GET, podpis X-Hub-Signature-256 przy POST)' },
  { methods: ['POST'], pattern: /^\/api\/client-comm\/twilio$/, why: 'Twilio: odpowiedzi klientów na numer firmy i statusy (podpis X-Twilio-Signature tokenem konta właściciela numeru)' },
  { methods: ['POST'], pattern: /^\/api\/email\/inbound$/, why: 'Resend: maile z fakturami na adres firmy (podpis Svix, RESEND_INBOUND_WEBHOOK_SECRET)' },
  { methods: ['GET'], pattern: /^\/api\/cron\/[a-z0-9-]+$/, why: 'Vercel Cron (CRON_SECRET)' },
  { methods: ['GET', 'POST'], pattern: /^\/api\/public\/wizyty\/[0-9a-f]{20,64}$/, why: 'link klienta do wizyty: wybór, zmiana lub odwołanie terminu (losowy token propozycji albo wizyty)' },
  { methods: ['GET', 'POST'], pattern: /^\/api\/public\/przechowalnia\/[0-9a-f]{20,64}$/, why: 'link klienta przechowalni opon: status kompletów i prośba o termin (losowy token klienta, najwyżej 3 otwarte prośby)' },
  { methods: ['GET'], pattern: /^\/api\/ksef\/auth\/session\/[^/]+$/, why: 'link KSeF dla klienta (token sesji)' },
  { methods: ['POST'], pattern: /^\/api\/ksef\/auth\/link\/[^/]+$/, why: 'link KSeF dla klienta: „Połącz z KSeF” (token sesji)' },
  { methods: ['GET'], pattern: /^\/api\/i18n\/dict$/, why: 'słownik języka programu (same napisy programu, także na stronie logowania)' },
  { methods: ['POST'], pattern: /^\/api\/i18n\/translate$/, why: 'tłumaczenie napisów programu (tylko z katalogu, bez danych firm)' },
  { methods: ['GET'], pattern: /^\/api\/i18n\/prefill$/, why: 'jednorazowy klucz (skrót w system_settings)' },
  { methods: ['GET', 'POST'], pattern: /^\/api\/visitor-chat$/, why: 'czat MiSKA dla gości strony (tylko wiedza o programie, limit na IP)' },
  { methods: ['POST'], pattern: /^\/api\/visitor-chat\/lead$/, why: 'kontakt zostawiony w czacie dla gości (limit na IP)' },
  { methods: ['POST'], pattern: /^\/api\/demo\/start$/, why: '„Wypróbuj demo”: zapis leada i konto demo (limit na IP)' },
]

export function isPublicApi(method: string, pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const m = method.toUpperCase()
  return PUBLIC_API.some(
    r => r.pattern.test(path) && (r.methods === '*' || r.methods.includes(m) || (m === 'HEAD' && r.methods.includes('GET'))),
  )
}

export const PUBLIC_API_RULES = PUBLIC_API
