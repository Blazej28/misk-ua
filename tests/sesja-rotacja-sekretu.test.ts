import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Audyt C-09 / OPS-010: rotacja SESSION_SECRET bez wylogowania wszystkich (SESSION_SECRET_OLD tylko do sprawdzania),
 * a brak SESSION_SECRET na produkcji jest głośnym błędem w logu (bez zatrzymania aplikacji).
 */

const OLD = 'stary-sekret-sesji-0123456789abcdef'
const NEW = 'nowy-sekret-sesji-0123456789abcdef'
const ENV = ['SESSION_SECRET', 'SESSION_SECRET_OLD', 'SUPABASE_SERVICE_ROLE_KEY', 'VERCEL_ENV'] as const
const saved: Record<string, string | undefined> = {}

async function load() {
  vi.resetModules()
  return import('@/lib/auth/session-token')
}

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k]
  for (const k of ENV) delete process.env[k]
})
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
  vi.restoreAllMocks()
})

const payload = () => ({ uid: 'u1', role: 'client', exp: Date.now() + 60_000 })

describe('rotacja klucza sesji (SESSION_SECRET_OLD)', () => {
  it('sesja podpisana starym kluczem działa po rotacji; nowe podpisuje tylko bieżący', async () => {
    process.env.SESSION_SECRET = OLD
    const m1 = await load()
    const oldToken = m1.signSession(payload())

    process.env.SESSION_SECRET = NEW
    process.env.SESSION_SECRET_OLD = OLD
    const m = await load()
    expect(m.verifySession(oldToken)?.uid).toBe('u1')
    const fresh = m.signSession(payload())
    expect(m.verifySession(fresh, NEW)?.uid).toBe('u1')
    expect(m.verifySession(fresh, OLD)).toBeNull()
    expect(m.getSessionVerifySecrets()).toEqual([NEW, OLD])
  })

  it('bez SESSION_SECRET_OLD stary token jest nieważny; za krótki stary klucz ignorowany', async () => {
    process.env.SESSION_SECRET = OLD
    const oldToken = (await load()).signSession(payload())
    process.env.SESSION_SECRET = NEW
    expect((await load()).verifySession(oldToken)).toBeNull()
    process.env.SESSION_SECRET_OLD = 'krotki'
    const m = await load()
    expect(m.getSessionVerifySecrets()).toEqual([NEW])
    expect(m.verifySession(oldToken)).toBeNull()
  })

  it('jawnie podany klucz sprawdza tylko ten klucz', async () => {
    process.env.SESSION_SECRET = NEW
    process.env.SESSION_SECRET_OLD = OLD
    const m = await load()
    const oldToken = m.signSession(payload(), OLD)
    expect(m.verifySession(oldToken, NEW)).toBeNull()
  })
})

describe('brak SESSION_SECRET', () => {
  it('na produkcji: głośny błąd w logu (raz), zapasowy klucz nadal działa – bez awarii', async () => {
    process.env.VERCEL_ENV = 'production'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key'
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const m = await load()
    const t = m.signSession(payload())
    expect(m.verifySession(t)?.uid).toBe('u1')
    expect(err).toHaveBeenCalledTimes(1)
    expect(String(err.mock.calls[0][0])).toMatch(/SESSION_SECRET/)
  })

  it('na podglądzie: zapasowy klucz bez błędu w logu', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key'
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const m = await load()
    expect(m.verifySession(m.signSession(payload()))?.uid).toBe('u1')
    expect(err).not.toHaveBeenCalled()
  })
})
