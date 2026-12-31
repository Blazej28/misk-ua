import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { signSession, SESSION_COOKIE } from '@/lib/auth/session-token'
import { SUPERADMIN_LOG_FAILED_TEXT } from '@/lib/auth/superadmin-action-log'

/**
 * Audyt B-11: zmiana danych przez superadmina przechodzi dopiero po zapisie w dzienniku (fail-closed).
 * Gdy wpis się nie zapisze – 503 z polskim komunikatem, trasa się nie wykona. Odczyty (GET) bez zmian.
 */

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret'
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.test'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const root = () => signSession({ uid: 'root', role: 'super_admin', exp: Date.now() + 60_000 })
const owner = () => signSession({ uid: 'u1', role: 'company_owner', exp: Date.now() + 60_000 })

function req(method: string, url: string, session: string) {
  return new NextRequest(new URL(url, 'https://app.test'), {
    method,
    headers: { host: 'app.test', origin: 'https://app.test', cookie: `${SESSION_COOKIE}=${session}` },
  })
}

describe('dziennik superadmina fail-closed (B-11)', () => {
  it('zapis do dziennika nieudany → zmiana superadmina odrzucona 503', async () => {
    const f = vi.fn(async () => {
      throw new Error('offline')
    })
    vi.stubGlobal('fetch', f)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await proxy(req('POST', '/api/invoices/sales', root()))
    expect(f).toHaveBeenCalledOnce()
    expect(res.status).toBe(503)
    expect(res.headers.get('x-middleware-next')).toBeNull()
    expect(await res.json()).toEqual({ success: false, error: SUPERADMIN_LOG_FAILED_TEXT })
  })

  it('odpowiedź bazy ≠ 2xx (np. 500) → 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 500 })),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await proxy(req('DELETE', '/api/documents/abc', root()))
    expect(res.status).toBe(503)
  })

  it('wpis zapisany → żądanie idzie dalej, a zapis jest przed przepuszczeniem', async () => {
    const f = vi.fn(async () => new Response(null, { status: 201 }))
    vi.stubGlobal('fetch', f)
    const res = await proxy(req('PATCH', '/api/invoices/sales/abc', root()))
    expect(f).toHaveBeenCalledOnce()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })

  it('odczyt superadmina i zmiana zwykłego konta – bez dziennika i bez czekania', async () => {
    const f = vi.fn(async () => {
      throw new Error('offline')
    })
    vi.stubGlobal('fetch', f)
    const get = proxy(req('GET', '/api/invoices/sales', root()))
    expect(get).not.toBeInstanceOf(Promise)
    expect((await get).status).toBe(200)
    const post = proxy(req('POST', '/api/invoices/sales', owner()))
    expect(post).not.toBeInstanceOf(Promise)
    expect((await post).status).toBe(200)
    expect(f).not.toHaveBeenCalled()
  })
})
