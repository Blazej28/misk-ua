/**
 * księgowanie bufora (POST /api/ksiegowosc, action 'post').
 * Atrapa bazy liczy zapytania i – jak PostgREST – oddaje najwyżej 1000 wierszy bez .range().
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { entryHash } from '@/lib/gl/hash'

type Entry = { id: string; year: number; booking_date: string; entry_no: number | null; created_at: string }
let buffer: Entry[] = []
let queries = 0
const updates: { id: string; entry_no: number; hash: string; prev_hash: string | null }[] = []

function client() {
  return {
    from(table: string) {
      const st: {
        op: string
        ins: string[] | null
        range: [number, number] | null
        payload: Record<string, unknown> | null
        eqs: Record<string, unknown>
      } = {
        op: 'select',
        ins: null,
        range: null,
        payload: null,
        eqs: {},
      }
      const result = (): { data: unknown; error: null } => {
        queries++
        if (table === 'gl_fiscal_years') return { data: { status: 'open' }, error: null }
        if (table !== 'gl_entries') return { data: null, error: null }
        if (st.op === 'update') {
          updates.push({
            id: String(st.eqs.id),
            ...(st.payload as { entry_no: number; hash: string; prev_hash: string | null }),
          })
          return { data: null, error: null }
        }
        if (st.eqs.year !== undefined) return { data: null, error: null } // ostatni numer w roku
        if (st.ins && !st.range) {
          const set = new Set(st.ins)
          return {
            data: buffer
              .filter(e => set.has(e.id))
              .map(e => ({
                ...e,
                company_id: 'c1',
                journal: 'PK',
                doc_number: `PK/${e.id}`,
                doc_date: e.booking_date,
                description: 'syntetyczny',
                counterparty_nip: null,
                gl_lines: [
                  { account_number: '402', side: 'debit', amount: 10 },
                  { account_number: '202', side: 'credit', amount: 10 },
                ],
              })),
            error: null,
          }
        }
        if (st.eqs.id !== undefined) {
          const e = buffer.find(x => x.id === st.eqs.id)!
          return {
            data: {
              ...e,
              company_id: 'c1',
              journal: 'PK',
              doc_number: `PK/${e.id}`,
              doc_date: e.booking_date,
              description: 'syntetyczny',
              counterparty_nip: null,
              gl_lines: [
                { account_number: '402', side: 'debit', amount: 10 },
                { account_number: '202', side: 'credit', amount: 10 },
              ],
            },
            error: null,
          }
        }
        // lista bufora: PostgREST max-rows 1000
        const [from, to] = st.range ?? [0, 999]
        return { data: buffer.slice(from, Math.min(to, from + 999) + 1), error: null }
      }
      const b: Record<string, unknown> = {}
      const chain = new Proxy(b, {
        get(_t, prop: string) {
          if (prop === 'then')
            return (res: (v: unknown) => void, rej: (e: unknown) => void) => Promise.resolve(result()).then(res, rej)
          if (prop === 'maybeSingle' || prop === 'single') return async () => result()
          return (...args: unknown[]) => {
            if (prop === 'update') {
              st.op = 'update'
              st.payload = args[0] as Record<string, unknown>
            }
            if (prop === 'insert') st.op = 'insert'
            if (prop === 'in') st.ins = args[1] as string[]
            if (prop === 'range') st.range = [args[0] as number, args[1] as number]
            if (prop === 'eq') st.eqs[String(args[0])] = args[1]
            return chain
          }
        },
      })
      return chain
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => client(), createClient: () => client() }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => client() }))
vi.mock('@/lib/auth/company-access', async orig => ({
  ...(await orig<typeof import('@/lib/auth/company-access')>()),
  requireCompanyAccess: async () => ({ access: { user: { id: 'u1' }, role: 'accountant' } }),
}))
vi.mock('@/lib/tax/access', async orig => ({
  ...(await orig<typeof import('@/lib/tax/access')>()),
  isAccountantFor: () => true,
}))
vi.mock('@/lib/gl/periods-server', async orig => ({
  ...(await orig<typeof import('@/lib/gl/periods-server')>()),
  periodClosedError: async () => {
    queries++
    return null
  },
}))

import { POST } from '@/app/api/ksiegowosc/route'

const post = () =>
  POST(
    new NextRequest('https://example.test/api/ksiegowosc', {
      method: 'POST',
      body: JSON.stringify({ company_id: 'c1', action: 'post', month: '2026-11' }),
    }),
  )

const makeBuffer = (n: number): Entry[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `e${String(i).padStart(5, '0')}`,
    year: 2026,
    booking_date: '2026-11-15',
    entry_no: null,
    created_at: `2026-11-15T10:00:${String(i % 60).padStart(2, '0')}Z`,
  }))

describe('księgowanie bufora', () => {
  beforeEach(() => {
    queries = 0
    updates.length = 0
  })

  it('N dowodów = najwyżej N + 5 zapytań (rok sprawdzany raz, treść dowodów porcjami)', async () => {
    buffer = makeBuffer(50)
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).posted).toBe(50)
    expect(queries).toBeLessThanOrEqual(50 + 5)
  })

  it('łańcuch sum kontrolnych bez zmian: numer i prev_hash kolejno', async () => {
    buffer = makeBuffer(5)
    await post()
    expect(updates.map(u => u.entry_no)).toEqual([1, 2, 3, 4, 5])
    let prev: string | null = null
    for (const [i, u] of updates.entries()) {
      expect(u.prev_hash).toBe(prev)
      const e = buffer[i]
      const expected = entryHash(
        {
          company_id: 'c1',
          year: 2026,
          entry_no: i + 1,
          journal: 'PK',
          doc_number: `PK/${e.id}`,
          doc_date: e.booking_date,
          booking_date: e.booking_date,
          description: 'syntetyczny',
          counterparty_nip: null,
          lines: [
            { account_number: '402', side: 'debit', amount: 10 },
            { account_number: '202', side: 'credit', amount: 10 },
          ],
        },
        prev,
      )
      expect(u.hash).toBe(expected)
      prev = u.hash
    }
  })

  it('bufor miesiąca > 1000 dowodów: księguje wszystkie (bez ucięcia max-rows)', async () => {
    buffer = makeBuffer(1500)
    const res = await post()
    expect((await res.json()).posted).toBe(1500)
  })
})
