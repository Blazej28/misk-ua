import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'
import { SA_LOCKED_TEXT, SA_UNLOCK_MAX_FAILS, saUnlockCode } from '@/lib/whatsapp/superadmin-core'

// Tryb „SA” na WhatsAppie: sam numer superadmina nie wystarcza (przejęty telefon / SIM swap) –
// trzeba odblokować tryb kodem 2FA, a kod nie trafia do logu rozmów.
let db: FakeDb
vi.mock('@/lib/ai/private', () => ({ generateText: vi.fn(async () => ({ text: 'odp', totalUsage: {} })) }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
const check = vi.fn()
vi.mock('@/lib/auth/two-factor', async orig => ({
  ...(await orig<typeof import('@/lib/auth/two-factor')>()),
  checkSecondFactor: (...a: unknown[]) => check(...a),
}))

const PHONE = '+48500100200'
const send = async (text: string) => {
  const { handleSuperAdminWhatsApp } = await import('@/lib/whatsapp/superadmin')
  return handleSuperAdminWhatsApp({ phone: PHONE, text, numMedia: 0, startTime: Date.now() })
}

beforeEach(() => {
  db = new FakeDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-08T10:30:00Z'))
  vi.stubEnv('MISK_SUPERADMIN_2FA', '')
  check.mockReset()
  db.rows('users').push({
    id: 'sa-1',
    name: 'Admin',
    role: 'super_admin',
    phone: PHONE,
    totp_enabled_at: '2026-12-01T10:00:00Z',
    totp_secret_enc: 'enc',
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('odblokowanie trybu SA kodem 2FA', () => {
  it('rozpoznaje kod po „SA”', () => {
    expect(saUnlockCode('123456')).toBe('123456')
    expect(saUnlockCode('123 456')).toBe('123456')
    expect(saUnlockCode('abcde-fgh23')).toBe('abcde-fgh23')
    expect(saUnlockCode('ile firm 123456')).toBeNull()
    expect(saUnlockCode('statystyki z 7 dni')).toBeNull()
    expect(saUnlockCode('1234567890')).toBeNull()
  })

  it('bez odblokowania pytanie dostaje odmowę i nie idzie do modelu', async () => {
    const r = await send('SA lista firm')
    expect(r).toEqual({ reply: SA_LOCKED_TEXT, background: null })
  })

  it('zły kod – odmowa; dobry kod – pytania działają; kod nie trafia do logu', async () => {
    check.mockResolvedValueOnce('invalid')
    expect((await send('SA 111111'))?.reply).toMatch(/nieprawidłowy/)
    check.mockResolvedValueOnce('ok')
    expect((await send('SA 222 222'))?.reply).toMatch(/odblokowany/)
    expect(check).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'sa-1' }), '222222')
    const r = await send('SA lista firm')
    expect(r?.background).toBeTypeOf('function')
    const log = JSON.stringify(db.rows('miska_conversations'))
    expect(log).not.toContain('111111')
    expect(log).not.toContain('222')
  })

  it('odblokowanie wygasa po 12 godzinach', async () => {
    check.mockResolvedValueOnce('ok')
    await send('SA 222222')
    vi.setSystemTime(new Date('2026-12-08T23:00:00Z'))
    expect((await send('SA lista firm'))?.reply).toBe(SA_LOCKED_TEXT)
  })

  it(`po ${SA_UNLOCK_MAX_FAILS} złych kodach w godzinie nawet dobry kod jest odrzucany`, async () => {
    check.mockResolvedValue('invalid')
    for (let i = 0; i < SA_UNLOCK_MAX_FAILS; i++) await send('SA 111111')
    check.mockResolvedValue('ok')
    expect((await send('SA 222222'))?.reply).toMatch(/zbyt wiele/)
    expect((await send('SA lista firm'))?.reply).toBe(SA_LOCKED_TEXT)
  })
})
