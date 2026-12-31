/**
 * Trasy API zablokowane dla sesji demo (sprawdza proxy.ts). Odczyt danych demo działa normalnie,
 * blokujemy to, co łączy się ze światem zewnętrznym albo wychodzi poza firmę demo.
 *
 * Zmiany danych (POST, PUT, PATCH, DELETE) działają na zasadzie listy dozwolonych (audyt 20.12.2026, K2-06):
 * przechodzi tylko trasa z lib/demo/api-allowed.ts. Nowa trasa jest w demo zablokowana, dopóki ktoś jej tam nie wpisze.
 * Lista poniżej ma pierwszeństwo i mówi, dlaczego trasa jest zablokowana.
 */
import { DEMO_ALLOWED_MUTATIONS } from './api-allowed'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const BLOCKED_ANY_METHOD: RegExp[] = [
  /^\/api\/nimda(\/|$)/, // panel superadmina
  /^\/api\/ksef-auth(\/|$)/, // logowanie do KSeF
  /^\/api\/integrations\/ksef(\/|$)/,
]

const BLOCKED_MUTATING: RegExp[] = [
  // połączenia z KSeF (przeglądanie i opisywanie pobranych faktur w demo działa)
  /^\/api\/ksef\/(auth|sync|diagnose|credentials|permissions)(\/|$)/,
  /^\/api\/ksef\/inbox\/sync$/,
  /^\/api\/ksef\/invoices\/(metadata|import)$/,
  /^\/api\/invoicing\/ksef(\/|$)/,
  /^\/api\/invoicing\/invoices\/[^/]+\/ksef-status$/,
  /^\/api\/integrations(\/|$)/,
  /^\/api\/agencja-pracy\/strona(\/wlasna)?$/, // dane agencji pracy widoczne w internecie na jej stronie i pobranie tej strony
  /^\/api\/public\/agencja-pracy(\/|$)/, // formularz na publicznej stronie agencji (prawdziwa agencja, e-mail)
  /^\/api\/companies$/, // nowa (prawdziwa) firma na koncie demo
  /^\/api\/zaloz-firme(\/|$)/, // „Załóż firmę z MiSK”: prawdziwa firma, konsultacja z księgową i AI
  /^\/api\/team(\/|$)/, // zaproszenia osób do firmy demo
  /^\/api\/whatsapp(\/|$)/,
  /^\/api\/company-phones(\/|$)/,
  /^\/api\/push\/test$/,
  // przyjmowanie zaproszeń do prawdziwych firm: e-mail konta demo nie jest potwierdzony
  // przechowalnia opon: wiadomości do klientów (e-mail, SMS)
  /^\/api\/przechowalnia\/sets\/[^/]+\/message$/,
  // przyjmowanie zaproszeń do prawdziwych firm: e-mail konta demo nie jest potwierdzony
  /^\/api\/join(\/|$)/,
  /^\/api\/me\/invitations(\/|$)/, // „Akceptuj” w oknie „Masz dostęp do firmy” (to samo co /api/join)
  /^\/api\/protokolant\/(invitations|zaproszenie)(\/|$)/,
  // Panel Bomba: nowa (prawdziwa) firma z dowolnym NIP i zaproszenia właściciela e-mailem/SMS-em z MiSK
  /^\/api\/przeniesienie\/(klient|zaproszenia)$/,
  /^\/api\/join-klient(\/|$)/,
  /^\/api\/mf\/wysylka$/, // JPK i deklaracje do prawdziwej bramki Ministerstwa Finansów
  /^\/api\/pit-prywatny\/urzad$/, // „Wyślij do urzędu” z konta prywatnego: zeznanie PIT do bramki e-Deklaracje MF
  /^\/api\/ecommerce\/connections$/, // klucze do prawdziwego konta PayPal / Allegro
  /^\/api\/client-comm\/(channels|billing)(\/|$)/, // prawdziwe konto SMS/WhatsApp, zamówienie doładowania w MiSK
  /^\/api\/projects\/[^/]+\/services\/[^/]+\/(sync|secrets(\/[^/]+)?)$/, // projekty informatyczne: prawdziwe konta w portalach i prawdziwe klucze
  /^\/api\/poczta\/mailing$/, // lista mailingowa: maile do prawdziwych firm z podłączonej skrzynki
  /^\/api\/tenders\/refresh$/, // wspólna lista przetargów wszystkich firm
  // panele administracji MiSK (chronione też rolą)
  /^\/api\/(super-admin|obsluga|billing|user-accountants|ai-stats|intent-patterns|ai-suggestions)(\/|$)/,
  /^\/api\/i18n\/translate$/, // wspólna tabela tłumaczeń
]

/** Wzorce tras (`/api/a/[id]`) z listy dozwolonych: metoda → wyrażenia. */
const ALLOWED = new Map<string, RegExp[]>()
for (const line of DEMO_ALLOWED_MUTATIONS) {
  const [path, methods] = line.split(' ')
  const re = new RegExp(`^${path.replace(/\[[^\]]+\]/g, '[^/]+')}$`)
  for (const m of methods.split(',')) ALLOWED.set(m, [...(ALLOWED.get(m) ?? []), re])
}

/** Czy blokada jest zapisana wprost (z powodem), a nie wynika z braku trasy na liście dozwolonych. */
export function demoBlockedExplicitly(method: string, pathname: string): boolean {
  if (BLOCKED_ANY_METHOD.some(r => r.test(pathname))) return true
  return MUTATING.has(method.toUpperCase()) && BLOCKED_MUTATING.some(r => r.test(pathname))
}

export function demoBlockedApi(method: string, pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const m = method.toUpperCase()
  if (demoBlockedExplicitly(m, path)) return true
  return MUTATING.has(m) && !(ALLOWED.get(m) ?? []).some(r => r.test(path))
}
