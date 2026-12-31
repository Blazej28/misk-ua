import { describe, it, expect, vi, beforeAll } from 'vitest'
import crypto from 'crypto'
import { NextRequest } from 'next/server'

const pending: Promise<unknown>[] = []
vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server')
  return { ...actual, after: (fn: () => Promise<unknown>) => void pending.push(fn()) }
})
const sent: unknown[] = []
vi.mock('@/lib/whatsapp/meta', async () => {
  const actual = await vi.importActual<typeof import('@/lib/whatsapp/meta')>('@/lib/whatsapp/meta')
  return {
    ...actual,
    metaMarkRead: async () => true,
    metaSendText: async (to: string, body: string) => (sent.push({ to, body }), { ok: true, id: 'wamid.OUT' }),
  }
})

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
        upsert: (row: { message_id?: string }) => ((filters.claim = row.message_id), q),
        delete: () => q,
        lt: () => q,
        update: () => q,
        then: (res: (v: unknown) => void) =>
          res({
            data:
              table === 'whatsapp_webhook_claims'
                ? existingSids.has(filters.claim as string)
                  ? []
                  : [{ message_id: filters.claim }]
                : table === 'whatsapp_messages' && existingSids.has(filters.message_sid as string)
                  ? [{ id: 'dup' }]
                  : null,
            error: null,
          }),
      })
      return q
    }
    return { from: chain, rpc: async () => ({}) }
  },
}))
vi.mock('@vercel/blob', () => ({ put: vi.fn() }))

const SECRET = 'app-secret'
const sign = (raw: string) => 'sha256=' + crypto.createHmac('sha256', SECRET).update(raw).digest('hex')
const payload = (id: string) =>
  JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { display_phone_number: '15551713451', phone_number_id: '1' },
              contacts: [{ profile: { name: 'Jan' }, wa_id: '48600100200' }],
              messages: [
                {
                  from: '48600100200',
                  id,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: 'text',
                  text: { body: 'VAT' },
                },
              ],
            },
          },
        ],
      },
    ],
  })
function req(raw: string, signature?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (signature) headers['x-hub-signature-256'] = signature
  return new NextRequest('http://localhost/api/whatsapp/meta-webhook', { method: 'POST', body: raw, headers })
}

beforeAll(() => {
  process.env.META_WA_APP_SECRET = SECRET
  process.env.META_WA_VERIFY_TOKEN = 'verify-me'
  process.env.META_WA_PHONE_NUMBER_ID = '1'
  process.env.META_WA_ACCESS_TOKEN = 'tok'
})

// Pierwszy import trasy (cały graf zależności) trwa ~3 s bez obciążenia – pod obciążeniem przekraczał domyślne
// 5 s limitu pierwszego testu (fałszywe „czerwone”). Import raz, z dłuższym limitem, przed testami.
beforeAll(async () => {
  await import('@/app/api/whatsapp/meta-webhook/route')
}, 60_000)

describe('/api/whatsapp/meta-webhook', () => {
  it('GET: zwraca challenge tylko przy zgodnym tokenie', async () => {
    const { GET } = await import('@/app/api/whatsapp/meta-webhook/route')
    const ok = await GET(
      new NextRequest(
        'http://localhost/api/whatsapp/meta-webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42',
      ),
    )
    expect(ok.status).toBe(200)
    expect(await ok.text()).toBe('42')
    const bad = await GET(
      new NextRequest(
        'http://localhost/api/whatsapp/meta-webhook?hub.mode=subscribe&hub.verify_token=zly&hub.challenge=42',
      ),
    )
    expect(bad.status).toBe(403)
  })

  it('POST bez podpisu albo z podrobionym → 403 i nic nie zapisuje', async () => {
    const { POST } = await import('@/app/api/whatsapp/meta-webhook/route')
    const raw = payload('wamid.1')
    expect((await POST(req(raw))).status).toBe(403)
    expect((await POST(req(raw, sign(raw + ' ')))).status).toBe(403)
    expect(inserted).toHaveLength(0)
  })

  it('ponowienie tej samej wiadomości (wamid) nie jest przetwarzane drugi raz', async () => {
    existingSids.add('wamid.DUP')
    const { POST } = await import('@/app/api/whatsapp/meta-webhook/route')
    const raw = payload('wamid.DUP')
    const res = await POST(req(raw, sign(raw)))
    expect(res.status).toBe(200)
    await Promise.all(pending.splice(0))
    expect(inserted).toHaveLength(0)
    expect(sent).toHaveLength(0)
  })

  it('poprawny podpis → zapisuje wiadomość i odpowiada przez Meta', async () => {
    const { POST } = await import('@/app/api/whatsapp/meta-webhook/route')
    const raw = payload('wamid.2')
    const res = await POST(req(raw, sign(raw)))
    expect(res.status).toBe(200)
    await Promise.all(pending.splice(0))
    expect(inserted.length).toBeGreaterThan(0)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'whatsapp:+48600100200' })
  })
})
