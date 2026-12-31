import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/ksiegowosc/route'

// zamknięcie roku i widok okresów nie mogą polegać na liście dowodów uciętej do 1000 wierszy
// (PostgREST max-rows). Atrapa bazy oddaje najwyżej 1000 wierszy na zapytanie – jak Supabase.

type Row = Record<string, unknown>
const MAX_ROWS = 1000
let entries: Row[] = []
let periods: Row[] = []
let updates: Row[] = []

function query(table: string) {
  const filters: [string, unknown][] = []
  let range: [number, number] | null = null
  let head = false
  let single = false
  let op: 'select' | 'update' = 'select'
  const src = () => (table === 'gl_entries' ? entries : table === 'gl_periods' ? periods : [{ status: 'open' }])
  const run = () => {
    if (op === 'update') {
      updates.push({ table })
      return { data: null, error: null }
    }
    let rows = src().filter(r => filters.every(([k, v]) => r[k] === undefined || r[k] === v))
    const count = rows.length
    if (head) return { data: null, count, error: null }
    if (range) rows = rows.slice(range[0], range[1] + 1)
    rows = rows.slice(0, MAX_ROWS)
    if (single) return { data: rows[0] ?? null, error: null }
    return { data: rows, error: null }
  }
  const q: Record<string, unknown> = {
    select: (_c?: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
    update: () => ((op = 'update'), q),
    insert: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, v]), q),
    like: () => q,
    in: () => q,
    order: () => q,
    limit: () => q,
    range: (a: number, b: number) => ((range = [a, b]), q),
    maybeSingle: () => ((single = true), q),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  }
  return q
}
const fake = { from: (t: string) => query(t) }

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fake }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => fake }))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({ access: { user: { id: 'u1' } } }),
}))
vi.mock('@/lib/tax/access', () => ({ isAccountantFor: () => true, isChiefAccountantFor: () => true }))
vi.mock('@/lib/gl/ledger', async orig => ({
  ...(await orig<typeof import('@/lib/gl/ledger')>()),
  loadAccounts: async () => ({ accounts: [], ready: true }),
}))

const COMPANY = 'c1'
beforeEach(() => {
  updates = []
  // 1500 zaksięgowanych dowodów 2026: 1000 w styczniu–listopadzie (pierwsze w kolejności), 500 w grudniu
  entries = Array.from({ length: 1500 }, (_, i) => {
    const m = i < 1000 ? 1 + (i % 11) : 12
    return {
      id: `e${String(i).padStart(5, '0')}`,
      company_id: COMPANY,
      year: 2026,
      booking_date: `2026-${String(m).padStart(2, '0')}-15`,
      status: i >= 1490 ? 'buffer' : 'posted',
    }
  })
  // miesiące 01–11 zamknięte, grudzień otwarty
  periods = Array.from({ length: 11 }, (_, i) => ({
    period: `2026-${String(i + 1).padStart(2, '0')}`,
    status: 'closed',
  }))
})

describe('zamknięcie roku ksiąg przy ponad 1000 dowodach', () => {
  it('close_year odrzuca rok z otwartym grudniem, nawet gdy grudniowe dowody są poza pierwszymi 1000 wierszami', async () => {
    entries = entries.map(e => ({ ...e, status: 'posted' }))
    const res = await POST(
      new NextRequest('http://x/api/ksiegowosc', {
        method: 'POST',
        body: JSON.stringify({ company_id: COMPANY, action: 'close_year', year: 2026 }),
      }),
    )
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.error).toMatch(/2026-12/)
    expect(updates).toHaveLength(0)
  })

  it('widok okresów liczy dowody grudnia (zaksięgowane i w buforze) spoza pierwszych 1000 wierszy', async () => {
    const res = await GET(new NextRequest(`http://x/api/ksiegowosc?company_id=${COMPANY}&year=2026&view=periods`))
    const body = await res.json()
    const dec = body.months.find((m: { period: string }) => m.period === '2026-12')
    expect(dec.posted).toBe(490)
    expect(dec.buffer).toBe(10)
    const total = body.months.reduce((s: number, m: { posted: number; buffer: number }) => s + m.posted + m.buffer, 0)
    expect(total).toBe(1500)
  })
})
