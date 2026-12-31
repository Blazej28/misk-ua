import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '@/lib/auth/session-token'

/**
 * Użytkownik z ciasteczka sesji (lib/session.ts) – testy zachowania dopisane po teście mutacyjnym
 *. Wszystkie dotychczasowe testy podmieniały lib/session albo sessionNotRevoked, więc usunięcie kontroli
 * „sesja unieważniona zmianą hasła”, „sesja zakończona Wyloguj” i „superadmin bez 2FA działa jak zwykłe konto”
 * przechodziło niezauważone. Tu prawdziwy podpis tokenu, baza w pamięci.
 */

let token: string | undefined
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (n === 'sk_session' && token ? { value: token } : undefined) }),
}))

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => {
      const f: [string, unknown][] = []
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (f.push([k, v]), q),
        maybeSingle: async () => ({
          data: (tables[t] ?? []).find(r => f.every(([k, v]) => r[k] === v)) ?? null,
          error: null,
        }),
      }
      return q
    },
  }),
}))

import { getRealSessionUser } from '@/lib/session'

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-sesja-mutacje-1234567'
  delete process.env.MISK_SUPERADMIN_2FA
})
beforeEach(() => {
  token = undefined
  tables.users = [
    { id: 'u1', email: 'jan@firma.test', name: 'Jan', role: 'client' },
    { id: 'root', email: 'root@misk.test', name: 'Root', role: 'super_admin' },
    {
      id: 'root2fa',
      email: 'r2@misk.test',
      name: 'Root',
      role: 'super_admin',
      totp_enabled_at: '2026-01-01',
      totp_secret_enc: 'v1.x',
    },
  ]
  tables.user_login_events = []
})

const login = (uid: string, extra: { iat?: number; sid?: string } = {}) =>
  (token = signSession({ uid, role: 'client', exp: Date.now() + 3_600_000, ...extra }))

describe('getRealSessionUser', () => {
  it('sesja wydana przed zmianą hasła („Wyloguj inne urządzenia”) jest nieważna', async () => {
    login('u1', { iat: Date.parse('2026-12-01T10:00:00Z') })
    expect((await getRealSessionUser())?.id).toBe('u1')
    tables.users[0].sessions_valid_after = '2026-12-01T11:00:00Z'
    expect(await getRealSessionUser()).toBeNull()
    // nowe logowanie po zmianie hasła działa
    login('u1', { iat: Date.parse('2026-12-01T12:00:00Z') })
    expect((await getRealSessionUser())?.id).toBe('u1')
  })

  it('sesja zakończona przyciskiem „Wyloguj” (skradziony token) jest nieważna', async () => {
    const sid = '11111111-2222-4333-8444-555555555555'
    tables.user_login_events = [{ id: sid, user_id: 'u1', logged_out_at: null }]
    login('u1', { sid })
    expect((await getRealSessionUser())?.id).toBe('u1')
    tables.user_login_events[0].logged_out_at = '2026-12-16T08:00:00Z'
    expect(await getRealSessionUser()).toBeNull()
  })

  it('superadmin bez 2FA działa jak zwykłe konto; z 2FA – jako superadmin', async () => {
    login('root')
    const u = await getRealSessionUser()
    expect(u?.role).toBe('client')
    expect(u?.superAdminNeeds2fa).toBe(true)
    login('root2fa')
    expect((await getRealSessionUser())?.role).toBe('super_admin')
  })
})
