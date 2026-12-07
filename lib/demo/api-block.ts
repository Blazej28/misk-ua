/**
 * Trasy API zablokowane dla sesji demo (sprawdza proxy.ts). Odczyt danych demo działa normalnie,
 * blokujemy tylko to, co łączy się ze światem zewnętrznym albo wychodzi poza firmę demo.
 */
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const BLOCKED_ANY_METHOD: RegExp[] = [
  /^\/api\/nimda(\/|$)/, // panel superadmina
  /^\/api\/ksef-auth(\/|$)/, // logowanie do KSeF
  /^\/api\/integrations\/ksef(\/|$)/,
]

const BLOCKED_MUTATING: RegExp[] = [
  // połączenia z KSeF (przeglądanie i opisywanie pobranych faktur w demo działa)
  /^\/api\/ksef\/(auth|sync|diagnose)(\/|$)/,
  /^\/api\/ksef\/inbox\/sync$/,
  /^\/api\/ksef\/invoices\/(metadata|import)$/,
  /^\/api\/invoicing\/ksef(\/|$)/,
  /^\/api\/integrations(\/|$)/,
  /^\/api\/companies$/, // nowa (prawdziwa) firma na koncie demo
  /^\/api\/team(\/|$)/, // zaproszenia osób do firmy demo
  /^\/api\/whatsapp(\/|$)/,
  /^\/api\/company-phones(\/|$)/,
  /^\/api\/push\/test$/,
  // przyjmowanie zaproszeń do prawdziwych firm: e-mail konta demo nie jest potwierdzony
  // przechowalnia opon: wiadomości do klientów (e-mail, SMS)
  /^\/api\/przechowalnia\/sets\/[^/]+\/message$/,
  /^\/api\/join(\/|$)/,
  /^\/api\/protokolant\/(invitations|zaproszenie)(\/|$)/,
]

export function demoBlockedApi(method: string, pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (BLOCKED_ANY_METHOD.some(r => r.test(path))) return true
  return MUTATING.has(method.toUpperCase()) && BLOCKED_MUTATING.some(r => r.test(path))
}
