import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Audyt C-11: czat gości liczył pytania przed rezerwacją – równoległa seria z jednego IP przekraczała limit.
 * Teraz: rezerwacja (insert), potem liczenie razem z nią; odrzucona rezerwacja jest usuwana. Bez sieci i bazy.
 */

type Row = { id: string; ip_hash: string; created_at: string; [k: string]: unknown }
let rows: Row[] = []
let seq = 0
const modelCalls: unknown[] = []
const tick = () => new Promise<void>(r => setTimeout(r, 0))

function table() {
  const filters: ((r: Row) => boolean)[] = []
  let mode: 'select' | 'insert' | 'update' | 'delete' = 'select'
  let payload: Record<string, unknown> = {}
  let head = false
  const q = {
    select(_c?: string, o?: { head?: boolean }) {
      if (o?.head) head = true
      return q
    },
    insert(p: Record<string, unknown>) {
      mode = 'insert'
      payload = p
      return q
    },
    update(p: Record<string, unknown>) {
      mode = 'update'
      payload = p
      return q
    },
    delete() {
      mode = 'delete'
      return q
    },
    eq(c: string, v: unknown) {
      filters.push(r => r[c] === v)
      return q
    },
    gte(c: string, v: string) {
      filters.push(r => String(r[c]) >= v)
      return q
    },
    // jedyne użycie: pomiń pytania ze strony „Co umie MiSKa” (page.is.null,page.neq./co-umie-miska)
    or(expr: string) {
      const skip = expr.split('page.neq.')[1]
      filters.push(r => r.page == null || r.page !== skip)
      return q
    },
    async single() {
      await tick()
      const row = { id: `r${++seq}`, created_at: new Date().toISOString(), ...payload } as Row
      rows.push(row)
      return { data: { id: row.id }, error: null }
    },
    then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
      return tick()
        .then(() => {
          const hit = rows.filter(r => filters.every(f => f(r)))
          if (mode === 'delete') rows = rows.filter(r => !hit.includes(r))
          if (mode === 'update') hit.forEach(r => Object.assign(r, payload))
          return head ? { count: hit.length, error: null } : { data: hit, error: null }
        })
        .then(res, rej)
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: () => table() }) }))
vi.mock('@/lib/ai/private', () => ({
  generateText: async (opts: unknown) => {
    modelCalls.push(opts)
    return { text: 'Odpowiedź', totalUsage: { inputTokens: 1, outputTokens: 1 } }
  },
}))
const tokens = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('@/lib/billing/usage', () => ({ recordAiTokens: async (e: Record<string, unknown>) => void tokens.push(e) }))
vi.mock('@/lib/office-commission/server', () => ({
  getOfficeCommissionSettings: async () => {
    throw new Error('bez bazy')
  },
}))

import { POST } from '@/app/api/visitor-chat/route'
import { VISITOR_LIMITS, hashIp } from '@/lib/visitor-chat/core'

const IP = '203.0.113.7'
const ask = (page = '/') =>
  POST(
    new NextRequest('https://app.test/api/visitor-chat', {
      method: 'POST',
      headers: { 'x-real-ip': IP, 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sesja-testowa-1234',
        page,
        messages: [{ role: 'user', content: 'Ile kosztuje program?' }],
      }),
    }),
  )

/** Pytania z tego IP zadane w ostatniej godzinie (przed testem). */
function seed(n: number) {
  const ip = hashIp(IP)
  for (let i = 0; i < n; i++)
    rows.push({ id: `old${i}`, ip_hash: ip, created_at: new Date(Date.now() - 60_000).toISOString() })
}

const ipRows = () => rows.filter(r => r.ip_hash === hashIp(IP)).length

beforeEach(() => {
  rows = []
  seq = 0
  modelCalls.length = 0
  tokens.length = 0
})

describe('czat gości: limit pytań przy równoległych żądaniach (C-11)', () => {
  it('seria równoległych pytań nie przekracza limitu na godzinę', async () => {
    const limit = VISITOR_LIMITS.perIpPerHour
    seed(limit - 1) // zostało jedno pytanie
    const res = await Promise.all(Array.from({ length: 8 }, () => ask()))
    const ok = res.filter(r => r.status === 200).length
    expect(ok).toBeLessThanOrEqual(1)
    expect(modelCalls.length).toBeLessThanOrEqual(1)
    expect(ipRows()).toBeLessThanOrEqual(limit)
    expect(res.every(r => r.status === 200 || r.status === 429)).toBe(true)
  })

  it('pojedynczo: ostatnie wolne pytanie przechodzi, następne 429 bez zapisu i bez modelu', async () => {
    const limit = VISITOR_LIMITS.perIpPerHour
    seed(limit - 1)
    expect((await ask()).status).toBe(200)
    expect(ipRows()).toBe(limit)
    const second = await ask()
    expect(second.status).toBe(429)
    expect((await second.json()).limit).toBe(true)
    expect(ipRows()).toBe(limit)
    expect(modelCalls).toHaveLength(1)
  })
})

describe('limit dobowy i koszt czatu gości (audyt 360, SEC-09)', () => {
  it('adres strony z przeglądarki nie omija limitu dobowego wszystkich gości', async () => {
    for (let i = 0; i < VISITOR_LIMITS.globalPerDay; i++)
      rows.push({
        id: `g${i}`,
        ip_hash: `inny${i}`,
        page: i % 2 ? '/' : '/co-umie-miska/czat',
        created_at: new Date(Date.now() - 60_000).toISOString(),
      })
    for (const page of ['/', '/co-umie-miska', '/co-umie-miska?x=1']) expect((await ask(page)).status).toBe(429)
    expect(modelCalls).toHaveLength(0)
  })

  it.skipIf(IS_UA)('pytania zadane z podanym adresem /co-umie-miska liczą się do limitu czatu', async () => {
    expect((await ask('/co-umie-miska')).status).toBe(200)
    expect(rows[0].page).not.toBe('/co-umie-miska')
  })

  it('odpowiedź dla gościa zapisuje koszt AI', async () => {
    await ask()
    expect(tokens).toMatchObject([
      { source: 'visitor_chat', companyId: null, usage: { inputTokens: 1, outputTokens: 1 } },
    ])
  })
})
