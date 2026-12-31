/**
 * Audyt 29.12.2026 SEC-01: link z zaproszenia widzi i kopiuje osoba zapraszająca, więc sam token nie dowodzi, że adres
 * należy do rejestrującej się osoby. Bez kodu z e-maila dało się założyć konto na cudzy adres (a po adresie
 * przypisywane są m.in. dostępy doradcy do prywatnych PIT-ów).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const { requested, available } = vi.hoisted(() => ({ requested: [] as string[], available: { value: true } }))
vi.mock('next/server', async orig => ({ ...((await orig()) as object), after: () => undefined }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false, sendEmail: async () => ({}), textToHtml: () => '' }))
vi.mock('@/lib/auth/email-code', () => ({
  emailCodesAvailable: () => available.value,
  requestEmailCode: async (_kind: string, email: string) => {
    requested.push(email)
    return { ok: true }
  },
  verifyEmailCode: async (_kind: string, _email: string, code: string) =>
    code === '123456' ? { ok: true, id: 'code-1' } : { ok: false, error: 'Zły kod' },
  markEmailCodeUsed: async () => undefined,
}))
vi.mock('@/lib/security/ip-rate-limit', async orig => ({
  ...((await orig()) as object),
  ipRateLimited: async () => false,
}))

import { POST } from '@/app/api/auth/register/route'

const register = (extra: Record<string, unknown> = {}) =>
  POST(
    new NextRequest(new URL('/api/auth/register', 'https://x'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Osoba Testowa',
        email: 'osoba@example.test',
        password: 'Tr4mwaj-zielony-77',
        inviteToken: 'token-1',
        ...extra,
      }),
    }),
  )

beforeEach(() => {
  db = new ChaosDb()
  requested.length = 0
  available.value = true
  db.rows('company_invitations').push({
    id: 'i1',
    token: 'token-1',
    kind: 'invite',
    email: 'osoba@example.test',
    status: 'pending',
    company_id: 'c1',
    role: 'client',
    expires_at: '2099-01-01T00:00:00Z',
  })
})

describe('rejestracja z zaproszenia wymaga kodu z e-maila', () => {
  it('sam token: konto nie powstaje, kod idzie na adres z zaproszenia', async () => {
    const res = await register()
    expect(res.status).toBe(202)
    expect(await res.json()).toMatchObject({ success: false, needsEmailCode: true })
    expect(requested).toEqual(['osoba@example.test'])
    expect(db.rows('users')).toEqual([])
  })

  it('zły kod: konto nie powstaje', async () => {
    const res = await register({ emailCode: '000000' })
    expect(res.status).toBe(400)
    expect(db.rows('users')).toEqual([])
  })

  it('wysyłka e-maili nie działa: konto nie powstaje bez potwierdzenia', async () => {
    available.value = false
    expect((await register()).status).toBe(503)
    expect(db.rows('users')).toEqual([])
  })

  it('dobry kod: konto powstaje', async () => {
    const res = await register({ emailCode: '123456' })
    expect(res.status).toBe(200)
    expect(db.rows('users')).toMatchObject([{ email: 'osoba@example.test' }])
  })
})
