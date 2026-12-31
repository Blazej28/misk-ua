import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ kind: 'service' }) }))

import {
  isUserTokenProblem,
  signUserToken,
  USER_TOKEN_TTL_S,
  userReadEnabled,
  withUserRead,
} from '@/lib/supabase/user-client'

// Przegląd architektury J-01: odczyt z tokenem użytkownika (RLS) z zapasem service role.

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

describe('signUserToken', () => {
  it('HS256 z rolą authenticated, misk_uid i krótkim czasem ważności', () => {
    const t = signUserToken('u-1', 'sekret', 1_800_000_000_000)
    const [h, b, sig] = t.split('.')
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' })
    const body = JSON.parse(Buffer.from(b, 'base64url').toString())
    expect(body).toMatchObject({ role: 'authenticated', misk_uid: 'u-1', iat: 1_800_000_000 })
    expect(body.exp - body.iat).toBe(USER_TOKEN_TTL_S)
    expect(sig).toBe(createHmac('sha256', 'sekret').update(`${h}.${b}`).digest('base64url'))
  })
})

describe('userReadEnabled', () => {
  it('włączony z sekretem i kluczem anon, wyłącznik MISK_USER_RLS=0', () => {
    process.env.SUPABASE_JWT_SECRET = 's'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'a'
    delete process.env.MISK_USER_RLS
    expect(userReadEnabled()).toBe(true)
    process.env.MISK_USER_RLS = '0'
    expect(userReadEnabled()).toBe(false)
    delete process.env.MISK_USER_RLS
    delete process.env.SUPABASE_JWT_SECRET
    expect(userReadEnabled()).toBe(false)
  })
})

describe('withUserRead', () => {
  it('bez konfiguracji czyta kluczem service role', async () => {
    delete process.env.SUPABASE_JWT_SECRET
    const out = await withUserRead({ id: 'u' }, async db => db)
    expect(out).toEqual({ kind: 'service' })
  })

  it('odrzucony token = ten sam odczyt kluczem service role i wpis [rls]', async () => {
    process.env.SUPABASE_JWT_SECRET = 's'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'a'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:9'
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await withUserRead({ id: 'u' }, async db => {
      if ((db as { kind?: string }).kind === 'service') return 'zapas'
      throw Object.assign(new Error('JWSError JWSInvalidSignature'), { code: 'PGRST301' })
    })
    expect(out).toBe('zapas')
    expect(log.mock.calls[0][0]).toMatch(/^\[rls\]/)
    log.mockRestore()
  })

  it('B-12: odmowa uprawnień (42501) NIE wraca do service role', async () => {
    process.env.SUPABASE_JWT_SECRET = 's'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'a'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:9'
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: string[] = []
    await expect(
      withUserRead({ id: 'u' }, async db => {
        seen.push((db as { kind?: string }).kind ?? 'user')
        throw Object.assign(new Error('permission denied for table sales_invoices'), { code: '42501' })
      }),
    ).rejects.toThrow('permission denied')
    expect(seen).toEqual(['user'])
    log.mockRestore()
  })

  it('inne błędy przechodzą dalej', async () => {
    process.env.SUPABASE_JWT_SECRET = 's'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'a'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:9'
    await expect(
      withUserRead({ id: 'u' }, async () => {
        throw new Error('column x does not exist')
      }),
    ).rejects.toThrow('column x')
  })

  it('rozpoznaje problemy z tokenem i uprawnieniami', () => {
    expect(isUserTokenProblem('PGRST301 JWSError JWSInvalidSignature')).toBe(true)
    expect(isUserTokenProblem('42501 permission denied for table sales_invoices')).toBe(false) // B-12: bez zapasu
    expect(isUserTokenProblem('JWT expired')).toBe(true)
    expect(isUserTokenProblem('timeout')).toBe(false)
  })
})
