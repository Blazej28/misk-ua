import { CC_COUNTRY } from '@/lib/client-comm/country'
import { demoOutboundBlocked } from '@/lib/demo/outbound'
import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/kinds'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'

/**
 * Jeden klient bramki SMS (SMSAPI) dla całej aplikacji (przegląd architektury F-19): komunikacja z klientami firm,
 * kurierzy, przechowalnia opon. Adres bramki z SMSAPI_URL albo z ustawień kraju; numer podaje wywołujący
 * (same cyfry z kierunkowym kraju).
 */
export async function smsapiDeliver(o: {
  token: string
  from?: string | null
  digits: string
  body: string
  /** Firma, w imieniu której idzie SMS – firma demo nie wysyła (sesja demo nie wysyła nigdy) */
  companyId?: string | null
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (isRecoveryMode()) return { ok: false, error: RECOVERY_BLOCKED_MESSAGE }
  if (await demoOutboundBlocked(o.companyId)) return { ok: false, error: DEMO_BLOCKED_MESSAGE }
  const body = new URLSearchParams({ to: o.digits, message: o.body.slice(0, 918), format: 'json', encoding: 'utf-8' })
  if (o.from) body.set('from', o.from)
  try {
    const res = await fetch(process.env.SMSAPI_URL || CC_COUNTRY.smsApiUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${o.token}` },
      body,
      signal: AbortSignal.timeout(15_000),
    })
    const json = (await res.json().catch(() => ({}))) as {
      error?: number
      message?: string
      list?: { id?: string }[]
    }
    if (!res.ok || json.error) return { ok: false, error: String(json.message || `błąd ${res.status}`) }
    return { ok: true, id: json.list?.[0]?.id || `smsapi-${Date.now()}` }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}
