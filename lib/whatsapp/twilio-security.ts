import { validateRequest } from 'twilio/lib/webhooks/webhooks'

/**
 * Zabezpieczenia integracji Twilio / WhatsApp.
 */

/** Maks. rozmiar pojedynczego załącznika pobieranego z Twilio (WhatsApp i tak ogranicza do 16 MB). */
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024

/**
 * Adresy, pod którymi Twilio mogło wywołać webhook. Podpis X-Twilio-Signature liczy się
 * z pełnego adresu URL, więc za proxy Vercel składamy go z nagłówków x-forwarded-*.
 * TWILIO_WEBHOOK_URL (opcjonalnie) = dokładny adres ustawiony w konsoli Twilio.
 */
export function webhookUrlCandidates(requestUrl: string, headers: Headers): string[] {
  const out = new Set<string>()
  const configured = process.env.TWILIO_WEBHOOK_URL
  if (configured) out.add(configured)
  const u = new URL(requestUrl)
  const host = headers.get('x-forwarded-host') || headers.get('host') || u.host
  const proto = (headers.get('x-forwarded-proto') || u.protocol.replace(':', '')).split(',')[0].trim()
  out.add(`${proto}://${host}${u.pathname}${u.search}`)
  out.add(requestUrl)
  return [...out]
}

/** Sprawdza podpis Twilio. Bez TWILIO_AUTH_TOKEN zawsze odrzuca. */
export function isValidTwilioSignature(
  signature: string | null,
  urls: string[],
  params: Record<string, string>,
  authToken = process.env.TWILIO_AUTH_TOKEN,
): boolean {
  if (!authToken || !signature) return false
  return urls.some(url => {
    try {
      return validateRequest(authToken, signature, url, params)
    } catch {
      return false
    }
  })
}

const MEDIA_PATH = /^\/2010-04-01\/Accounts\/(AC[0-9a-fA-F]{32})\/Messages\/(MM|SM)[0-9a-fA-F]{32}\/Media\/ME[0-9a-fA-F]{32}$/

/**
 * Czy adres załącznika to plik z API Twilio naszego konta.
 * Tylko takim adresom wysyłamy dane logowania Twilio (inaczej podrobione MediaUrl
 * wysłałoby klucz Twilio na serwer atakującego).
 */
export function isAllowedTwilioMediaUrl(url: string, accountSid = process.env.TWILIO_ACCOUNT_SID): boolean {
  if (!accountSid) return false
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.hostname !== 'api.twilio.com' || u.port || u.username || u.password) return false
  const m = MEDIA_PATH.exec(u.pathname)
  return !!m && m[1] === accountSid
}

/** Ścieżka /api/media/<...> → adres Twilio albo null, gdy to nie jest plik naszego konta. */
export function mediaProxyPathToUrl(path: string[]): string | null {
  const url = `https://api.twilio.com/${path.map(encodeURIComponent).join('/')}`
  return isAllowedTwilioMediaUrl(url) ? url : null
}
