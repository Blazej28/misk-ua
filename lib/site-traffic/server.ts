import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requestIp } from '@/lib/security/ip-rate-limit'
import { shiftDay, TRAFFIC_BOT, warsawDay, type TrafficKind, type TrafficRow } from './core'

/**
 * Anonimowy znacznik osoby na jeden dzień: skrót z IP, przeglądarki i soli zmienianej codziennie.
 * Nie zapisujemy IP ani niczego w przeglądarce; jutro ta sama osoba ma inny znacznik.
 */
export function visitorHash(headers: Headers, day: string): string | null {
  const ip = requestIp(headers)
  const ua = headers.get('user-agent') || ''
  if (!ip && !ua) return null
  const salt = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'misk-ruch'
  return createHash('sha256').update(`${salt}:ruch:${day}:${ip}:${ua}`).digest('hex').slice(0, 32)
}

export const isBotRequest = (headers: Headers) => TRAFFIC_BOT.test(headers.get('user-agent') || '')

export interface TrafficEventInput {
  kind: TrafficKind
  path: string | null
  source: string
  referrer_host: string | null
  campaign: string | null
  target: string | null
  device: 'telefon' | 'komputer' | null
}

/** Zapisuje zdarzenia jednej osoby (błędy tylko w logu – strona ich nie widzi). */
export async function saveTrafficEvents(headers: Headers, events: TrafficEventInput[]): Promise<void> {
  if (!events.length || isBotRequest(headers)) return
  const day = warsawDay()
  const visitor = visitorHash(headers, day)
  if (!visitor) return
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('site_traffic_events').insert(events.map(e => ({ ...e, day, visitor })))
  if (error) console.error('[ruch] zapis:', error.message)
  // Co jakiś czas sprzątamy wpisy starsze niż 400 dni (porównanie rok do roku zostaje)
  if (Math.random() < 0.01)
    await supabase
      .from('site_traffic_events')
      .delete()
      .lt('day', shiftDay(day, 400))
      .then(
        () => {},
        () => {},
      )
}

/** Dokończona rejestracja (z /register, bez zaproszeń do firmy). Źródło = to, z którego ta osoba weszła dziś. */
export async function recordSignupDone(headers: Headers): Promise<void> {
  if (isBotRequest(headers)) return
  // Strona dla reklam (/start) osobno, żeby porównać ją ze zwykłą rejestracją
  const from = /^https?:\/\/[^/]+\/start(?:[/?#]|$)/.test(headers.get('referer') || '') ? '/start' : '/register'
  await saveTrafficEvents(headers, [
    {
      kind: 'rejestracja',
      path: from,
      source: 'wewnetrzne',
      referrer_host: null,
      campaign: null,
      target: null,
      device: /mobile|android|iphone|ipad/i.test(headers.get('user-agent') || '') ? 'telefon' : 'komputer',
    },
  ])
}

/** Lejek dzień × źródło z bazy (funkcja site_traffic_report). */
export async function loadTrafficRows(days: number): Promise<TrafficRow[]> {
  const today = warsawDay()
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.rpc('site_traffic_report', {
    p_from: shiftDay(today, Math.max(1, days) - 1),
    p_to: today,
  })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map(r => ({
    day: String(r.day).slice(0, 10),
    source: String(r.source ?? 'bezposrednie'),
    visitors: Number(r.visitors ?? 0),
    views: Number(r.views ?? 0),
    clickers: Number(r.clickers ?? 0),
    starters: Number(r.starters ?? 0),
    signups: Number(r.signups ?? 0),
  }))
}
