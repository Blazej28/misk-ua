import crypto from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Webhooki dostawców i powrót z banku – testy zachowania tras dopisane po teście mutacyjnym
 *. Przeżywały: trasa poczty przychodzącej ignorująca wynik
 * podpisu Svix, a w powrocie z banku (Enable Banking) – brak przypięcia state do osoby,
 * brak terminu ważności i brak jednorazowego zajęcia state.
 */

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}

vi.mock('next/server', async orig => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => void fn(),
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => {
      let patch: Row | null = null
      const f: ((r: Row) => boolean)[] = []
      const rows = () => (tables[t] ?? []).filter(r => f.every(x => x(r)))
      const apply = () => {
        const rs = rows()
        if (patch) rs.forEach(r => Object.assign(r, patch))
        return rs.map(r => ({ ...r }))
      }
      const q = {
        select: () => q,
        update: (p: Row) => ((patch = p), q),
        insert: async () => ({ data: null, error: null }),
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        neq: (k: string, v: unknown) => (f.push(r => r[k] !== v), q),
        limit: () => q,
        maybeSingle: async () => ({ data: apply()[0] ?? null, error: null }),
        then: (res: (v: { data: Row[]; error: null }) => void) => res({ data: apply(), error: null }),
      }
      return q
    },
  }),
}))
const { saveInbound, applyProviderStatus, handleReceivedEmail } = vi.hoisted(() => ({
  saveInbound: vi.fn(async () => undefined),
  applyProviderStatus: vi.fn(async () => undefined),
  handleReceivedEmail: vi.fn(async (_e?: unknown) => ({ ok: true })),
}))
vi.mock('@/lib/client-comm/inbound', () => ({ saveInbound, applyProviderStatus }))
vi.mock('@/lib/client-comm/secret', () => ({ unsealToken: () => 'AC00000000000000000000000000000000:tok-firmy' }))
vi.mock('@/lib/email/signature', () => ({ appBaseUrl: () => 'https://app.test' }))
vi.mock('@/lib/email/inbound', () => ({ handleReceivedEmail }))
vi.mock('@/lib/enable-banking/client', () => ({
  eb: {
    createSession: async () => {
      throw new Error('SESSION_CREATED')
    },
  },
  transactionsByWindows: async () => [],
  transactionsLongest: async () => [],
  EbApiError: class extends Error {},
}))

// Zapis zdarzenia przed odpowiedzią ma własne testy (tests/webhooki-zapis-przed-odpowiedzia.test.ts)
vi.mock('@/lib/email/inbound-events', () => ({
  storeEmailEvent: async () => 'new',
  processEmailEvent: (e: unknown) => handleReceivedEmail(e),
}))

import { POST as inboundPOST } from '@/app/api/email/inbound/route'
import { completeConnection } from '@/lib/enable-banking/server'

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
  saveInbound.mockClear()
  applyProviderStatus.mockClear()
  handleReceivedEmail.mockClear()
})

describe('poczta przychodząca (Resend / Svix)', () => {
  const key = Buffer.from('klucz-testowy-svix-0123456789')
  beforeAll(() => {
    process.env.RESEND_INBOUND_WEBHOOK_SECRET = 'whsec_' + key.toString('base64')
    process.env.RESEND_API_KEY = 're_test'
  })
  afterAll(() => {
    delete process.env.RESEND_INBOUND_WEBHOOK_SECRET
    delete process.env.RESEND_API_KEY
  })
  const body = JSON.stringify({ type: 'email.received', data: { email_id: 'e1' } })
  const post = (sig: string, ts = String(Math.floor(Date.now() / 1000))) =>
    inboundPOST(
      new NextRequest('https://app.test/api/email/inbound', {
        method: 'POST',
        headers: { 'svix-id': 'msg_1', 'svix-timestamp': ts, 'svix-signature': sig },
        body,
      }),
    )
  const sign = (ts: string) => 'v1,' + crypto.createHmac('sha256', key).update(`msg_1.${ts}.${body}`).digest('base64')

  it('zły podpis → 401 i mail nie jest przetwarzany', async () => {
    const ts = String(Math.floor(Date.now() / 1000))
    const res = await post('v1,' + Buffer.alloc(32).toString('base64'), ts)
    expect(res.status).toBe(401)
    expect(handleReceivedEmail).not.toHaveBeenCalled()
  })
  it('poprawny podpis → przyjęte i przetworzone', async () => {
    const ts = String(Math.floor(Date.now() / 1000))
    expect((await post(sign(ts), ts)).status).toBe(200)
    expect(handleReceivedEmail).toHaveBeenCalledTimes(1)
  })
})

describe('Enable Banking: powrót z banku (state)', () => {
  const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
  const seed = (startedMsAgo = 60_000) => {
    tables.bank_connections = [
      {
        id: 'c1',
        company_id: 'A',
        status: 'pending',
        created_by: 'u1',
        auth_state_hash: hash('stan-1'),
        auth_started_at: new Date(Date.now() - startedMsAgo).toISOString(),
      },
    ]
  }

  it('state rozpoczęty przez inną osobę jest odrzucany', async () => {
    seed()
    await expect(completeConnection({ state: 'stan-1', code: 'k', userId: 'u2' })).rejects.toThrow(/inna osoba/)
    expect(tables.bank_connections[0].auth_state_hash).toBe(hash('stan-1'))
  })
  it('state starszy niż 1 h jest odrzucany', async () => {
    seed(2 * 3600_000)
    await expect(completeConnection({ state: 'stan-1', code: 'k', userId: 'u1' })).rejects.toThrow(/zbyt długo/)
  })
  it('podwójny powrót z banku tym samym state: sesję zakłada tylko jeden', async () => {
    seed()
    const r = await Promise.allSettled([
      completeConnection({ state: 'stan-1', code: 'k', userId: 'u1' }),
      completeConnection({ state: 'stan-1', code: 'k', userId: 'u1' }),
    ])
    const msgs = r.map(x => (x.status === 'rejected' ? String((x.reason as Error).message) : 'ok'))
    expect(msgs.filter(m => m === 'SESSION_CREATED')).toHaveLength(1)
    expect(msgs.filter(m => /nieważny albo został już użyty/.test(m))).toHaveLength(1)
  })
})
