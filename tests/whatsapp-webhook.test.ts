import { describe, it, expect, vi, beforeAll } from 'vitest'
import crypto from 'crypto'
import { NextRequest } from 'next/server'

const inserted: unknown[] = []
const existingSids = new Set<string>()
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => {
    const chain = (table: string) => {
      const filters: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q,
        eq: (k: string, v: unknown) => ((filters[k] = v), q),
        or: () => q,
        in: () => q,
        is: () => q,
        limit: () => q,
        order: () => q,
        single: () => q,
        maybeSingle: () => q,
        insert: (row: unknown) => (inserted.push({ table, row }), q),
        update: () => q,
        then: (res: (v: unknown) => void) =>
          res({
            data:
              table === 'whatsapp_messages' && existingSids.has(filters.message_sid as string) ? [{ id: 'dup' }] : null,
            error: null,
          }),
      })
      return q
    }
    return { from: chain, rpc: async () => ({}) }
  },
}))
vi.mock('@vercel/blob', () => ({ put: vi.fn() }))

const TOKEN = 'tok'
const URL_ = 'https://twojasuperksiegowa.pl/api/whatsapp/webhook'
function sign(params: Record<string, string>) {
  const data = Object.keys(params).sort().reduce((a, k) => a + k + params[k], URL_)
  return crypto.createHmac('sha1', TOKEN).update(Buffer.from(data, 'utf-8')).digest('base64')
}
function req(params: Record<string, string>, signature?: string) {
  const body = new URLSearchParams(params)
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
    'x-forwarded-host': 'twojasuperksiegowa.pl',
    'x-forwarded-proto': 'https',
  }
  if (signature) headers['x-twilio-signature'] = signature
  return new NextRequest('http://localhost/api/whatsapp/webhook', { method: 'POST', body, headers })
}

beforeAll(() => {
  process.env.TWILIO_AUTH_TOKEN = TOKEN
  process.env.TWILIO_ACCOUNT_SID = 'AC' + 'a'.repeat(32)
})

describe('POST /api/whatsapp/webhook', () => {
  const params = { From: 'whatsapp:+48600100200', To: 'whatsapp:+48111', Body: 'VAT', MessageSid: 'SM1', NumMedia: '0' }

  it('bez podpisu → 403 i nic nie zapisuje', async () => {
    const { POST } = await import('@/app/api/whatsapp/webhook/route')
    const res = await POST(req(params))
    expect(res.status).toBe(403)
    expect(inserted).toHaveLength(0)
  })

  it('podrobiony podpis → 403', async () => {
    const { POST } = await import('@/app/api/whatsapp/webhook/route')
    const res = await POST(req({ ...params, From: 'whatsapp:+48999' }, sign(params)))
    expect(res.status).toBe(403)
  })

  it('ponowienie tej samej wiadomości (MessageSid) nie jest przetwarzane drugi raz', async () => {
    existingSids.add('SM1')
    const { POST } = await import('@/app/api/whatsapp/webhook/route')
    const res = await POST(req(params, sign(params)))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('<Response></Response>')
    expect(inserted).toHaveLength(0)
  })

  it('poprawny podpis → przetwarza i odpowiada TwiML', async () => {
    const p = { ...params, MessageSid: 'SM2' }
    const { POST } = await import('@/app/api/whatsapp/webhook/route')
    const res = await POST(req(p, sign(p)))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('<Message>')
    expect(inserted.length).toBeGreaterThan(0)
  })
})
