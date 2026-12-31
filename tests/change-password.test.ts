import { describe, it, expect, vi, beforeEach } from 'vitest'
import bcrypt from 'bcryptjs'

// Fałszywa baza: jeden wiersz users
const db: { users: { id: string; password_hash: string | null }[] } = { users: [] }
let session: { id: string } | null = null

vi.mock('@/lib/session', () => ({
  getSessionUser: async () => session,
  getRealSessionUser: async () => session,
  getSession: async () => null,
}))
vi.mock('@/lib/auth/revoke-sessions', () => ({
  revokeOtherSessions: async () => ({ ok: true, token: null, exp: null }),
  setRenewedSessionCookie: () => {},
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      let patch: Record<string, unknown> | null = null
      const filters: [string, unknown][] = []
      const rows = () => db.users.filter(r => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v))
      const q = {
        select: () => q,
        update: (p: Record<string, unknown>) => ((patch = p), q),
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => {
          if (patch) rows().forEach(r => Object.assign(r, patch))
          res({ data: null, error: null })
        },
      }
      return q
    },
  }),
}))

import { POST } from '@/app/api/auth/change-password/route'

const call = (body: unknown) =>
  POST(new Request('http://x/api/auth/change-password', { method: 'POST', body: JSON.stringify(body) }) as never)

beforeEach(async () => {
  db.users = [{ id: 'u1', password_hash: await bcrypt.hash('Tymczasowe-1', 4) }]
  session = { id: 'u1' }
})

describe('POST /api/auth/change-password', () => {
  it('bez sesji → 401', async () => {
    session = null
    expect((await call({ currentPassword: 'Tymczasowe-1', newPassword: 'NoweHaslo123' })).status).toBe(401)
  })

  it('złe obecne hasło → 400 i hasło bez zmian', async () => {
    const before = db.users[0].password_hash
    const res = await call({ currentPassword: 'zle-haslo', newPassword: 'NoweHaslo123' })
    expect(res.status).toBe(400)
    expect(db.users[0].password_hash).toBe(before)
  })

  it('za krótkie nowe hasło → 400', async () => {
    expect((await call({ currentPassword: 'Tymczasowe-1', newPassword: 'krotkie' })).status).toBe(400)
  })

  it('poprawne dane → nowe hasło działa, stare nie', async () => {
    const res = await call({ currentPassword: 'Tymczasowe-1', newPassword: 'NoweHaslo123' })
    expect(res.status).toBe(200)
    expect(await bcrypt.compare('NoweHaslo123', db.users[0].password_hash!)).toBe(true)
    expect(await bcrypt.compare('Tymczasowe-1', db.users[0].password_hash!)).toBe(false)
  })
})
