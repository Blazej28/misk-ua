import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

interface Sub {
  endpoint?: unknown
  keys?: { p256dh?: unknown; auth?: unknown }
}

/**
 * Tylko serwery powiadomień przeglądarek (Chrome/Android, Firefox, Edge/Windows, Safari/Apple):
 * serwer aplikacji wysyła na ten adres żądania, więc dowolny adres byłby furtką do sieci (przegląd 15.12, G-4).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/,
]
const isPushEndpoint = (u: unknown): u is string => {
  if (typeof u !== 'string' || u.length > 1000) return false
  try {
    const url = new URL(u)
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some(r => r.test(url.hostname.toLowerCase()))
  } catch {
    return false
  }
}
const isKey = (k: unknown): k is string =>
  typeof k === 'string' && k.length > 0 && k.length <= 200 && /^[A-Za-z0-9_\-=]+$/.test(k)

/** POST /api/push/subscribe {subscription} – ta przeglądarka dostaje powiadomienia o nowych wiadomościach. */
export async function POST(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => null)) as { subscription?: Sub } | null
  const s = body?.subscription
  if (!s || !isPushEndpoint(s.endpoint) || !isKey(s.keys?.p256dh) || !isKey(s.keys?.auth))
    return jsonError(400, 'Nieprawidłowa subskrypcja')
  const supabase = createServiceRoleClient()
  // Ten sam adres u innej osoby: przepisujemy go tylko z tymi samymi kluczami (ta sama przeglądarka, inne konto)
  const { data: other } = await supabase
    .from('push_subscriptions')
    .select('user_id, p256dh, auth')
    .eq('endpoint', s.endpoint)
    .maybeSingle()
  if (other && other.user_id !== g.user.id && (other.p256dh !== s.keys!.p256dh || other.auth !== s.keys!.auth))
    return jsonError(409, 'Nieprawidłowa subskrypcja')
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: g.user.id,
      endpoint: s.endpoint,
      p256dh: s.keys!.p256dh,
      auth: s.keys!.auth,
      user_agent: (request.headers.get('user-agent') ?? '').slice(0, 300),
    },
    { onConflict: 'endpoint' },
  )
  if (error) {
    console.error('[push] subscribe:', error.message)
    return jsonError(500, 'Nie udało się włączyć powiadomień')
  }
  return NextResponse.json({ success: true })
}

/** DELETE /api/push/subscribe {endpoint} – wyłącza powiadomienia na tej przeglądarce. */
export async function DELETE(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null
  if (!isPushEndpoint(body?.endpoint)) return jsonError(400, 'Brak adresu subskrypcji')
  await createServiceRoleClient()
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', body!.endpoint)
    .eq('user_id', g.user.id)
  return NextResponse.json({ success: true })
}
