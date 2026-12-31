import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Tokeny i czas odpowiedzi (FINAL HARDENING, pkt 4):
 * - klucz /api/i18n/prefill jest jednorazowy i zużywany atomowo (drugie użycie i równoległe użycie = 403),
 * - reset hasła: wysyłka kodu idzie po odpowiedzi (after), więc czas odpowiedzi nie zależy od tego,
 *   czy konto istnieje (wcześniej istniejące konto czekało na dostawcę e-mail).
 */
type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
const afterTasks: (() => unknown)[] = []
let sendEmailImpl: () => Promise<unknown> = async () => ({ ok: true })

function from(table: string) {
  let del = false
  let insert: Row | null = null
  const filters: ((r: Row) => boolean)[] = []
  const q = {
    select: () => q,
    delete: () => ((del = true), q),
    insert: (r: Row) => ((insert = r), q),
    eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q),
    is: (k: string, v: unknown) => (filters.push(r => (r[k] ?? null) === v), q),
    gte: () => q,
    ilike: (k: string, v: string) => (filters.push(r => String(r[k]).toLowerCase() === v.toLowerCase()), q),
    order: () => q,
    limit: () => q,
    maybeSingle: async () => {
      const rows = (tables[table] ??= []).filter(r => filters.every(f => f(r)))
      return { data: rows[0] ? { ...rows[0] } : null, error: null }
    },
    then: (res: (v: { data: Row[]; error: null; count: number }) => void) => {
      const t = (tables[table] ??= [])
      if (insert) {
        t.push(insert)
        return res({ data: [], error: null, count: 0 })
      }
      const rows = t.filter(r => filters.every(f => f(r)))
      if (del) tables[table] = t.filter(r => !rows.includes(r))
      res({ data: rows.map(r => ({ ...r })), error: null, count: 0 })
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from }) }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: () => sendEmailImpl(),
  textToHtml: (s: string) => s,
}))
vi.mock('@/lib/i18n/server', () => ({ prefill: async () => ({ ok: true, translated: 1 }) }))
vi.mock('next/server', async orig => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, after: (fn: () => unknown) => afterTasks.push(fn) }
})
vi.mock('@/lib/security/ip-rate-limit', () => ({ ipRateLimited: async () => false }))

const TOKEN = 'klucz-prefill-testowy-1234567890'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
  afterTasks.length = 0
  sendEmailImpl = async () => ({ ok: true })
  process.env.SESSION_SECRET = 'test-secret-tokeny-1234567890'
  process.env.RESEND_API_KEY = 'test'
})

function prefillReq(headers: Record<string, string> = {}, qs = 'lang=en') {
  return new NextRequest(`http://localhost/api/i18n/prefill?${qs}`, { headers })
}

describe('i18n prefill – klucz jednorazowy', () => {
  beforeEach(() => {
    tables.system_settings = [{ key: 'i18n_prefill_token_sha256', value: sha(TOKEN) }]
  })

  it('pierwsze użycie (nagłówek Bearer) przechodzi, drugie tym samym kluczem = 403', async () => {
    const { GET } = await import('@/app/api/i18n/prefill/route')
    const a = await GET(prefillReq({ authorization: `Bearer ${TOKEN}` }))
    expect(a.status).toBe(200)
    expect(tables.system_settings).toHaveLength(0)
    const b = await GET(prefillReq({ authorization: `Bearer ${TOKEN}` }))
    expect(b.status).toBe(403)
  })

  it('dwa równoległe żądania – przechodzi tylko jedno', async () => {
    const { GET } = await import('@/app/api/i18n/prefill/route')
    const [a, b] = await Promise.all([
      GET(prefillReq({}, `lang=en&token=${TOKEN}`)),
      GET(prefillReq({}, `lang=de&token=${TOKEN}`)),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 403])
  })

  it('zły klucz i zły język nie zużywają klucza', async () => {
    const { GET } = await import('@/app/api/i18n/prefill/route')
    expect((await GET(prefillReq({ authorization: 'Bearer zly' }))).status).toBe(403)
    expect((await GET(prefillReq({ authorization: `Bearer ${TOKEN}` }, 'lang=xx'))).status).toBe(400)
    expect(tables.system_settings).toHaveLength(1)
  })
})

describe('reset hasła – czas odpowiedzi nie zdradza konta', () => {
  it('istniejące konto: odpowiedź nie czeka na dostawcę e-mail (wysyłka w after)', async () => {
    tables.users = [{ id: 'u1', email: 'jan@firma.pl', is_demo: false }]
    let sent = 0
    sendEmailImpl = () => (sent++, new Promise(() => {})) // dostawca „wisi”
    const { POST } = await import('@/app/api/auth/password-reset/route')
    const req = new NextRequest('http://localhost/api/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email: 'jan@firma.pl' }),
    })
    const res = await Promise.race([POST(req), new Promise<'timeout'>(r => setTimeout(() => r('timeout'), 500))])
    expect(res).not.toBe('timeout')
    expect((res as Response).status).toBe(200)
    expect(sent).toBe(0)
    expect(afterTasks).toHaveLength(1)
    void afterTasks[0]()
    expect(sent).toBe(1)
  })

  it('brak konta: ta sama odpowiedź, nic nie trafia do wysyłki', async () => {
    const { POST } = await import('@/app/api/auth/password-reset/route')
    const req = new NextRequest('http://localhost/api/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email: 'nikt@firma.pl' }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(afterTasks).toHaveLength(0)
  })
})
