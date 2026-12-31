/**
 * Ochrona przed CSRF (żądania wysłane z cudzej strony w imieniu zalogowanej osoby).
 *
 * Ciasteczko sesji ma SameSite=Lax, a to dodatkowa warstwa: żądanie zmieniające dane (POST/PUT/PATCH/DELETE)
 * do /api/* jest odrzucane, gdy przeglądarka mówi, że przyszło z innej witryny (Sec-Fetch-Site: cross-site)
 * albo nagłówek Origin wskazuje inny adres niż ten, pod który trafiło. Wyjątek: webhooki dostawców
 * (serwer–serwer, bez Origin, mają własny podpis albo losowy klucz w adresie).
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

const WEBHOOKS: RegExp[] = [
  /^\/api\/whatsapp\/meta-webhook$/,
  /^\/api\/email\/inbound$/,
  /^\/api\/payu\/notify\/[^/]+$/,
  /^\/api\/couriers\/webhook\/[^/]+\/[^/]+$/,
]

/**
 * Formularz agencji pracy wklejony na jej własnej stronie (public/agencja.js) wysyła zgłoszenie z innej domeny.
 * Trasa nie czyta sesji ani ciasteczek, więc cudza strona nic nie zrobi w imieniu zalogowanej osoby; ma limit na IP.
 */
const CROSS_SITE_FORMS: RegExp[] = [/^\/api\/public\/agencja-pracy\/[a-z0-9-]{3,40}$/]

type HeaderLike = { get(name: string): string | null }

/**
 * Trasy, których GET przy okazji zapisuje w bazie (przeliczenia ZUS, rozliczenia, protokoły):
 * otwarte z cudzej strony (link, przekierowanie) są odrzucane jak zapisy (przegląd 15.12, E11).
 */
const GET_WITH_WRITES: RegExp[] = [
  /^\/api\/office\/zus\/kedu$/,
  /^\/api\/office\/zus\/zgloszenia$/,
  /^\/api\/client\/settlements$/,
  /^\/api\/protokolant$/,
]

export function crossSiteBlocked(method: string, pathname: string, headers: HeaderLike): boolean {
  if (SAFE_METHODS.has(method.toUpperCase()))
    return (
      method.toUpperCase() === 'GET' &&
      GET_WITH_WRITES.some(r => r.test(pathname)) &&
      (headers.get('sec-fetch-site') || '').toLowerCase() === 'cross-site'
    )
  if (WEBHOOKS.some(r => r.test(pathname))) return false
  if (method.toUpperCase() === 'POST' && CROSS_SITE_FORMS.some(r => r.test(pathname))) return false
  if ((headers.get('sec-fetch-site') || '').toLowerCase() === 'cross-site') return true
  const origin = headers.get('origin')
  if (!origin) return false // serwer–serwer albo stara przeglądarka; sesja i SameSite nadal obowiązują
  if (origin === 'null') return true
  const host = (headers.get('x-forwarded-host') || headers.get('host') || '').split(',')[0].trim().toLowerCase()
  try {
    return new URL(origin).host.toLowerCase() !== host
  } catch {
    return true
  }
}
