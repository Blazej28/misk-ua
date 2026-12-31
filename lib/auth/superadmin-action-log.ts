import { parsePreview } from '@/lib/auth/preview-as'

/**
 * Dziennik superadmina (scripts/428-dziennik-superadmina.sql): każda zmiana na /api/* zrobiona przez superadmina
 * (i każda zmiana w panelu obsługi programu, SERVICE_PANEL_WRITE_PATHS),
 * także w „Widoku jako”. Zapisuje proxy.ts przed wykonaniem żądania, więc wpis jest także wtedy, gdy trasa
 * nie sprawdza dostępu przez wspólne funkcje. Bez treści żądania – tylko kto, kiedy, metoda, ścieżka i firma.
 * Zapis jest „fail-closed” (audyt B-11): gdy wpis się nie zapisze, proxy odrzuca zmianę (503) – superadmin
 * nie może zmienić danych bez śladu w dzienniku. Odczyty (GET) nie są zapisywane ani blokowane.
 * Ten plik nie importuje next/headers ani klienta Supabase (działa w proxy).
 */

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const ID = /^[A-Za-z0-9_-]{1,64}$/
/** Wylogowanie i sygnał „jestem aktywny” to nie są działania w danych. */
const SKIP = [/^\/api\/auth\/(logout|heartbeat|session)(\/|$)/]
/**
 * Panel „Obsługa programu MiSK”: stawki, firma wystawiająca faktury, pakiety, zawieszanie biur, dopisywanie środków.
 * Zmiany osoby z obsługi programu (nie superadmina) też idą do dziennika, fail-closed (audyt 20.12.2026 S2-N01, S5-N01).
 * Trasy same sprawdzają, czy to obsługa programu (requireServiceAccess); wpis jest zapisany przed tym sprawdzeniem.
 */
export const SERVICE_PANEL_WRITE_PATHS = [
  /^\/api\/obsluga(\/|$)/,
  /^\/api\/nimda\/(comm-billing|prowizja-biur)(\/|$)/,
  /^\/api\/billing\/(overview|pricing|cost-model)(\/|$)/,
]

export interface SuperadminActionRow {
  actor_id: string
  preview_user_id: string | null
  company_id: string | null
  method: string
  path: string
  correlation_id: string | null
}

/** Ciasteczko z firmą wybraną w programie (lib/active-company.ts) – osobne dla każdego konta. */
export const activeCompanyCookieName = (userId: string) => `sk_active_company_${userId}`

/**
 * Wiersz dziennika albo null, gdy żądanie nie jest zmianą superadmina. W „Widoku jako” firma jest odczytywana
 * z ciasteczka oglądanej osoby (program działa wtedy na jej wyborze firmy).
 */
export function superadminActionRow(input: {
  method: string
  pathname: string
  session: { uid: string; role: string } | null
  previewCookie?: string | null
  cookie: (name: string) => string | null | undefined
  correlationId?: string | null
}): SuperadminActionRow | null {
  const method = input.method.toUpperCase()
  const s = input.session
  if (!s || !WRITE_METHODS.has(method)) return null
  if (!input.pathname.startsWith('/api/') || SKIP.some(r => r.test(input.pathname))) return null
  if (s.role !== 'super_admin' && !SERVICE_PANEL_WRITE_PATHS.some(r => r.test(input.pathname))) return null
  const preview = parsePreview(input.previewCookie, { by: s.uid })
  const previewUser = preview?.userId && preview.userId !== s.uid ? preview.userId : null
  let company: string | null = null
  try {
    const raw = input.cookie(activeCompanyCookieName(previewUser ?? s.uid))
    const v = raw ? decodeURIComponent(raw) : ''
    company = ID.test(v) ? v : null
  } catch {
    company = null
  }
  return {
    actor_id: s.uid,
    preview_user_id: previewUser,
    company_id: company,
    method,
    path: input.pathname.slice(0, 300),
    correlation_id: input.correlationId && ID.test(input.correlationId) ? input.correlationId : null,
  }
}

export const SUPERADMIN_LOG_FAILED_TEXT =
  'Nie udało się zapisać działania w dzienniku superadmina – zmiana nie została wykonana. Spróbuj ponownie za chwilę.'

/**
 * Zapis przez PostgREST (service role). Zwraca true, gdy wpis jest w dzienniku; false przy błędzie
 * (sieć, limit 3 s, odpowiedź inna niż 2xx, także 404 = brak tabeli) – wtedy proxy odrzuca zmianę.
 * Bez adresu i klucza bazy (środowisko bez Supabase) nie ma gdzie zapisać ani czego zmienić – true.
 */
export async function writeSuperadminAction(
  row: SuperadminActionRow,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return true
  try {
    const res = await fetchImpl(`${url}/rest/v1/superadmin_action_log`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(3000),
    })
    if (res.ok) return true
    console.error('[superadmin-log] zapis nieudany – zmiana odrzucona:', res.status)
    return false
  } catch (e) {
    console.error('[superadmin-log] zapis nieudany – zmiana odrzucona:', (e as Error)?.message)
    return false
  }
}
