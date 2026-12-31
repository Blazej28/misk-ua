import { describe, it, expect, vi, beforeEach } from 'vitest'

// getSessionUser w „Widoku jako”: superadmin dostaje wybraną osobę, nikt inny nie zyskuje nic z ciasteczka
const users: Record<
  string,
  { id: string; role: string; email: string; name: string; totp_enabled_at?: string; totp_secret_enc?: string }
> = {
  root: {
    id: 'root',
    role: 'super_admin',
    email: 'r@t',
    name: 'root',
    totp_enabled_at: '2026-12-15',
    totp_secret_enc: 'x',
  },
  root2: {
    id: 'root2',
    role: 'super_admin',
    email: 'r2@t',
    name: 'root2',
    totp_enabled_at: '2026-12-15',
    totp_secret_enc: 'x',
  },
  ksiegowa: { id: 'ksiegowa', role: 'accountant', email: 'k@t', name: 'Księgowa' },
  klient: { id: 'klient', role: 'client', email: 'c@t', name: 'Klient' },
}
let uid: string | null = null
let previewCookie: string | undefined

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'sk_preview_as' && previewCookie
        ? { value: previewCookie }
        : name === 'sk_session'
          ? { value: 'x' }
          : undefined,
  }),
}))
vi.mock('@/lib/auth/session-token', () => ({
  SESSION_COOKIE: 'sk_session',
  signSession: () => '',
  getSessionSecret: () => 'test-secret-preview-1234',
  verifySession: () => (uid ? { uid, exp: Date.now() + 1000 } : null),
  sessionNotRevoked: () => true,
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      let id = ''
      const q = {
        select: () => q,
        eq: (_k: string, v: string) => ((id = v), q),
        maybeSingle: async () => ({ data: users[id] ?? null, error: null }),
      }
      return q
    },
  }),
}))

import { getSessionUser, getRealSessionUser } from '@/lib/session'
import { encodePreview } from '@/lib/auth/preview-as'

// ciasteczko wydane przez /api/nimda/podglad superadminowi „root” (podpisane)
const issued = (userId: string, by = 'root') => encodePreview({ companyId: '0', userId, by })

beforeEach(() => {
  uid = null
  previewCookie = undefined
})

describe('getSessionUser w widoku jako', () => {
  it('superadmin bez widoku to on sam', async () => {
    uid = 'root'
    expect((await getSessionUser())?.id).toBe('root')
  })
  it('superadmin w widoku dostaje wybraną osobę z previewBy', async () => {
    uid = 'root'
    previewCookie = issued('ksiegowa')
    const u = await getSessionUser()
    expect(u?.id).toBe('ksiegowa')
    expect(u?.role).toBe('accountant')
    expect(u?.previewBy?.id).toBe('root')
    expect((await getRealSessionUser())?.id).toBe('root')
  })
  it('zwykły użytkownik z podrobionym ciasteczkiem zostaje sobą', async () => {
    uid = 'klient'
    previewCookie = issued('ksiegowa', 'klient')
    const u = await getSessionUser()
    expect(u?.id).toBe('klient')
    expect(u?.previewBy).toBeUndefined()
  })
  it('innego superadmina ani nieistniejącej osoby nie udajemy', async () => {
    uid = 'root'
    previewCookie = issued('root2')
    expect((await getSessionUser())?.id).toBe('root')
    previewCookie = issued('nikt')
    expect((await getSessionUser())?.id).toBe('root')
  })
})
