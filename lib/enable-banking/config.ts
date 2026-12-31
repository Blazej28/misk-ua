/**
 * Konfiguracja Enable Banking (Open Banking PSD2, AIS) – tylko po stronie serwera.
 *
 * Zmienne środowiskowe (Vercel → Settings → Environment Variables):
 *  - ENABLE_BANKING_APP_ID       – Application ID z panelu Enable Banking (to samo co „kid” w JWT),
 *  - ENABLE_BANKING_PRIVATE_KEY  – klucz prywatny RSA w formacie PEM (cały plik z liniami BEGIN/END)
 *                                  albo ten sam PEM zakodowany w base64 (jedna linia),
 *  - ENABLE_BANKING_ENV          – sandbox | production (informacyjnie: środowisko wynika z aplikacji, do której należy klucz),
 *  - ENABLE_BANKING_REDIRECT_URL – opcjonalnie; domyślnie <NEXT_PUBLIC_APP_URL>/api/enable-banking/callback,
 *  - ENABLE_BANKING_ENCRYPTION_KEY – opcjonalnie; bez niej sesję banku szyfruje klucz z SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY (seal.ts).
 * Klucz prywatny nigdy nie trafia do przeglądarki: brak prefiksu NEXT_PUBLIC_ i import tylko w trasach API.
 */

export const EB_API_BASE = 'https://api.enablebanking.com'
export const CALLBACK_PATH = '/api/enable-banking/callback'

export type EbEnvironment = 'sandbox' | 'production'

export interface EbConfig {
  appId: string
  privateKey: string
  environment: EbEnvironment
  redirectUrl: string
}

/** PEM z wartości zmiennej: dosłowny PEM (także z \n zapisanymi jako tekst) albo PEM w base64. */
export function normalizePem(raw: string): string {
  let v = raw.trim().replace(/^['"]|['"]$/g, '')
  if (!v.includes('-----BEGIN')) {
    try {
      const decoded = Buffer.from(v, 'base64').toString('utf8')
      if (decoded.includes('-----BEGIN')) v = decoded.trim()
    } catch {
      /* zostaw jak jest – błąd zgłosi crypto przy podpisie */
    }
  }
  return v.replace(/\\n/g, '\n')
}

export function appBaseUrl(): string {
  const u =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000')
  return u.replace(/\/+$/, '')
}

/** Brakujące zmienne (puste = gotowe). Nie zwraca wartości, tylko nazwy. */
export function missingConfig(): string[] {
  const miss: string[] = []
  if (!process.env.ENABLE_BANKING_APP_ID) miss.push('ENABLE_BANKING_APP_ID')
  if (!process.env.ENABLE_BANKING_PRIVATE_KEY) miss.push('ENABLE_BANKING_PRIVATE_KEY')
  return miss
}

export function getConfig(): EbConfig {
  const miss = missingConfig()
  if (miss.length)
    throw new Error(`Połączenie z bankiem nie jest skonfigurowane na serwerze (brak: ${miss.join(', ')}).`)
  const env = (process.env.ENABLE_BANKING_ENV || 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox'
  return {
    appId: process.env.ENABLE_BANKING_APP_ID!.trim(),
    privateKey: normalizePem(process.env.ENABLE_BANKING_PRIVATE_KEY!),
    environment: env,
    redirectUrl: (process.env.ENABLE_BANKING_REDIRECT_URL || `${appBaseUrl()}${CALLBACK_PATH}`).trim(),
  }
}
