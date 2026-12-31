import { NextRequest, NextResponse, after } from 'next/server'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { normalizeActivityPath } from '@/lib/activity/path'
import { classifySource, cleanUtm, isReferralPath, isTrackedPath, OWN_HOSTS, referrerHost, type TrafficKind } from '@/lib/site-traffic/core'
import { saveTrafficEvents, type TrafficEventInput } from '@/lib/site-traffic/server'

export const dynamic = 'force-dynamic'

const KINDS = new Set<TrafficKind>(['wejscie', 'klik', 'start'])
const TARGETS = new Set(['/register', '/demo', '/zaloz-firme', '/p', '/polecenie', '/polecaj'])

/**
 * POST /api/public/ruch – statystyka strony publicznej bez cookies (sendBeacon ze strony).
 * { events: [{ kind: 'wejscie'|'klik'|'start', path, ref, utm_source, utm_campaign, fbclid, gclid, pol, target }] }
 * Zapisuje tylko: dzień, rodzaj, ścieżkę, źródło, domenę poprzedniej strony, kampanię i dzienny skrót osoby.
 */
export async function POST(request: NextRequest) {
  const none = new NextResponse(null, { status: 204 })
  if (await ipRateLimited('ruch', request.headers, 300, 60 * 60 * 1000)) return none
  const body = await request.json().catch(() => null)
  const raw = Array.isArray(body?.events) ? (body.events as unknown[]).slice(0, 10) : []
  const ownHost = (request.headers.get('host') || '').split(':')[0].toLowerCase()
  const ua = request.headers.get('user-agent') || ''
  const device = /mobile|android|iphone|ipad/i.test(ua) ? 'telefon' : 'komputer'
  const events: TrafficEventInput[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const e = x as Record<string, unknown>
    const kind = e.kind as TrafficKind
    if (!KINDS.has(kind)) continue
    const path = normalizeActivityPath(typeof e.path === 'string' ? e.path : '')
    if (!path || path.length > 200 || !isTrackedPath(path)) continue
    const refHost = referrerHost(typeof e.ref === 'string' ? e.ref : null)
    const target = typeof e.target === 'string' && TARGETS.has(e.target) ? e.target : null
    if (kind === 'klik' && !target) continue
    const referral = e.pol === true || isReferralPath(path)
    events.push({
      kind,
      path,
      source: classifySource({
        refHost,
        ownHosts: [...OWN_HOSTS, ownHost],
        utmSource: typeof e.utm_source === 'string' ? e.utm_source : null,
        path,
        clickIds: { fbclid: !!e.fbclid, gclid: !!e.gclid },
        referral,
      }),
      referrer_host: refHost,
      // Wejście z linku polecającego, które źródło ma inne (np. Facebook): kampania „polecenie”
      campaign: cleanUtm(e.utm_campaign) ?? (referral && kind === 'wejscie' ? 'polecenie' : null),
      target,
      device,
    })
  }
  if (events.length) after(() => saveTrafficEvents(request.headers, events))
  return none
}
