/**
 * Sprawdzanie odcinków czasu przysłanych przez przeglądarkę (POST /api/office/time/auto).
 * Czyste funkcje (testy: tests/czas-pracy-chaos.test.ts).
 */
import { SEGMENT_MAX_AGE_DAYS, SEGMENT_MAX_SECONDS } from './auto-time-tracker'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** O tyle zegar komputera może się różnić, zanim przesuniemy godziny do zegara serwera (opóźnienie sieci to nie błąd zegara). */
const CLOCK_TOLERANCE_MS = 60_000

export interface CleanSegment {
  id: string
  company_id: string
  office: string | null
  started_at: string
  ended_at: string
}

/** Różnica zegara przeglądarki i serwera; 0, gdy mieści się w tolerancji albo nie da się jej policzyć. */
export function clockOffsetMs(sentAt: unknown, now: number): number {
  const sent = typeof sentAt === 'string' ? Date.parse(sentAt) : NaN
  const diff = now - sent
  return Number.isFinite(diff) && Math.abs(diff) > CLOCK_TOLERANCE_MS ? diff : 0
}

/** Poprawny odcinek albo null (zły UUID, za długi, z przyszłości, starszy niż tydzień). */
export function cleanSegment(raw: unknown, offsetMs: number, now: number): CleanSegment | null {
  const s = (raw ?? {}) as Record<string, unknown>
  const id = String(s.id ?? '')
  const company = String(s.company_id ?? '')
  const from = Date.parse(String(s.started_at ?? '')) + offsetMs
  const to = Date.parse(String(s.ended_at ?? '')) + offsetMs
  if (!UUID_RE.test(id) || !company || !Number.isFinite(from) || !Number.isFinite(to)) return null
  const secs = (to - from) / 1000
  if (secs <= 0 || secs > SEGMENT_MAX_SECONDS) return null
  if (to > now + CLOCK_TOLERANCE_MS || from < now - SEGMENT_MAX_AGE_DAYS * 86_400_000) return null
  return {
    id: id.toLowerCase(),
    company_id: company,
    office: typeof s.office === 'string' && s.office ? s.office : null,
    started_at: new Date(from).toISOString(),
    ended_at: new Date(to).toISOString(),
  }
}
