// Sesja „Zapamiętaj mnie na 30 dni” wygasa po bezczynności (bez odświeżenia strony przez MISK_SESSION_IDLE_DAYS, domyślnie 7 dni).
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { sessionIdleExpired, sessionIdleMs } from '@/lib/session'

const DAY = 86_400_000
const now = Date.parse('2026-12-18T12:00:00Z')

afterEach(() => {
  delete process.env.MISK_SESSION_IDLE_DAYS
})

describe('wygaśnięcie sesji po bezczynności', () => {
  it('domyślnie 7 dni od ostatniej aktywności', () => {
    expect(sessionIdleMs()).toBe(7 * DAY)
    expect(sessionIdleExpired({ last_seen_at: new Date(now - 6 * DAY).toISOString() }, now)).toBe(false)
    expect(sessionIdleExpired({ last_seen_at: new Date(now - 8 * DAY).toISOString() }, now)).toBe(true)
  })

  it('bez aktywności liczy od chwili logowania; brak dat nie wylogowuje', () => {
    expect(sessionIdleExpired({ created_at: new Date(now - 10 * DAY).toISOString() }, now)).toBe(true)
    expect(sessionIdleExpired({}, now)).toBe(false)
  })

  it('limit ustawiany zmienną MISK_SESSION_IDLE_DAYS', () => {
    process.env.MISK_SESSION_IDLE_DAYS = '1'
    expect(sessionIdleExpired({ last_seen_at: new Date(now - 2 * DAY).toISOString() }, now)).toBe(true)
  })
})
