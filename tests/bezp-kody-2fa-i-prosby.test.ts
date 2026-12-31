import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeClient, fakeOpts, store } from './bezpieczenstwo/fakedb'

/** Audyt: P4-01 (limit kodów 2FA na konto, nie na adres IP) i P4-02 (/api/join bez nazwy firmy i bez spamu). */
let me: Record<string, unknown> | null = null
const mails: unknown[] = []
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 0 }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: async (m: unknown) => (mails.push(m), {}),
  textToHtml: () => '',
}))

import { checkSecondFactor, clearCodeGuesses } from '@/lib/auth/two-factor'
import { currentStep, generateTotpSecret, hashRecoveryCode, totpAt, totpSealer } from '@/lib/auth/totp'

beforeEach(() => {
  // losowe sprzątanie starych wpisów: atrapa bazy nie zna `lt`, więc usunęłaby wszystkie
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  vi.stubEnv('SESSION_SECRET', 'sekret-testowy-0123456789-0123456789')
  for (const k of Object.keys(store)) delete store[k]
  fakeOpts.autoId = true
  mails.length = 0
})

describe('P4-01 limit kodów 2FA', () => {
  const secret = generateTotpSecret()
  const account = () => {
    const u = {
      id: 'u1',
      totp_secret_enc: totpSealer.seal(secret),
      totp_enabled_at: '2026-01-01',
      totp_last_step: null,
      totp_recovery_hashes: [hashRecoveryCode('ABCDE-FGHJK')],
    }
    store.users = [u]
    return u as never
  }
  it('po 10 kodach w godzinie nie przechodzi nawet dobry kod; reset hasła zeruje licznik', async () => {
    const u = account()
    for (let i = 0; i < 10; i++) expect(await checkSecondFactor(u, '000000')).toBe('invalid')
    expect(await checkSecondFactor(u, totpAt(secret, currentStep()))).toBe('limited')
    await clearCodeGuesses('u1')
    expect(await checkSecondFactor(u, totpAt(secret, currentStep()))).toBe('ok')
  })
  it('inne konto nie jest blokowane', async () => {
    const u = account()
    for (let i = 0; i < 11; i++) await checkSecondFactor(u, '000000')
    expect(await checkSecondFactor({ ...(u as object), id: 'u2' } as never, '000000')).toBe('invalid')
  })
})

describe('P4-02 prośba o dołączenie po NIP', () => {
  const ask = async (nip: string) => {
    const { POST } = await import('@/app/api/join/route')
    return POST(
      new NextRequest('https://x/api/join', { method: 'POST', body: JSON.stringify({ action: 'request', nip }) }),
    )
  }
  beforeEach(() => {
    me = { id: 'obcy', role: 'client', email: 'obcy@x.pl', name: 'Obcy' }
    store.companies = Array.from({ length: 8 }, (_, i) => ({
      id: `C${i}`,
      name: `Tajna nazwa ${i}`,
      nip: `123456789${i}`,
      deleted_at: null,
    }))
  })
  it('odpowiedź i lista próśb nie zdradzają nazwy firmy', async () => {
    const r = await ask('1234567890')
    expect(r.status).toBe(200)
    expect(JSON.stringify(await r.json())).not.toContain('Tajna')
    store.company_invitations = [
      { id: 'p', kind: 'request', user_id: 'obcy', status: 'pending', companies: { name: 'Tajna', nip: '1' } },
      { id: 'a', kind: 'request', user_id: 'obcy', status: 'accepted', companies: { name: 'Moja', nip: '2' } },
    ]
    const { GET } = await import('@/app/api/join/route')
    const j = await (await GET()).json()
    expect(j.requests.map((x: { company: string }) => x.company)).toEqual(['Firma o NIP 1', 'Moja'])
  })
  it('szósta prośba w godzinie dostaje 429', async () => {
    const codes = []
    for (let i = 0; i < 6; i++) codes.push((await ask(`123456789${i}`)).status)
    expect(codes).toEqual([200, 200, 200, 200, 200, 429])
  })
})
