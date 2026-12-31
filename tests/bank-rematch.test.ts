import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// „Dopasuj ponownie”: tylko operacje nierozliczone (status new, bez rozliczonej kwoty)
const filters: Record<string, unknown> = {}
let rows: Record<string, unknown>[] = []
let blockedError: { message: string } | null = null
const applied: string[] = []
const appliedPurchase: string[] = []
const marked: string[] = []

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      const f: Record<string, unknown> = {}
      let cols = ''
      q.select = (c: string) => ((cols = c), q)
      for (const op of ['order', 'range', 'in']) q[op] = () => q
      q.eq = (k: string, v: unknown) => {
        filters[`${table}.${k}`] = v
        f[k] = v
        return q
      }
      q.then = (res: (v: unknown) => void) =>
        res(
          cols.includes('auto_match_blocked') && blockedError
            ? { data: null, error: blockedError }
            : { data: rows.filter(r => r.status === f.status), error: null },
        )
      return q
    },
  }),
}))
vi.mock('@/lib/bank/matching', () => ({
  openInvoices: async () => [{ id: 'inv', source: 'sales', paid_amount: 0 }],
  autoPick: (tx: { id: string }) => [{ source: 'sales', id: 'inv', amount: 1, tx: tx.id }],
  applyMatch: async (tx: { id: string; amount: number }) => {
    applied.push(tx.id)
    return tx.amount
  },
  markAutoMatched: async (ids: string[]) => {
    marked.push(...ids)
  },
}))
vi.mock('@/lib/bank/purchase', () => ({
  openPurchaseInvoices: async () => [{ id: 'p', paid_amount: 0 }],
  applyPurchaseMatch: async (tx: { id: string; amount: number }) => {
    appliedPurchase.push(tx.id)
    return -tx.amount
  },
}))
vi.mock('@/lib/bank/purchase-rank', () => ({ autoPickPurchase: () => [{ id: 'p', amount: 1 }] }))
vi.mock('@/lib/bank/coverage', () => ({ notifyUncovered: async () => {} }))
vi.mock('@/lib/bank/prepaid', () => ({
  detectTopUps: async () => new Set<string>(),
  settleCompanyPrepaid: async () => ({ settled: 0, amount: 0 }),
}))

const guard = vi.fn()
vi.mock('@/lib/invoicing/api-guard', () => ({ guardCompany: (...a: unknown[]) => guard(...a) }))

const tx = (id: string, amount: number, status: string, matched_amount = 0) => ({
  id,
  company_id: 'A',
  booking_date: '2026-11-01',
  amount,
  currency: 'PLN',
  status,
  matched_amount,
  title: null,
  counterparty_name: null,
  counterparty_account: null,
})

beforeEach(() => {
  for (const k of Object.keys(filters)) delete filters[k]
  applied.length = 0
  appliedPurchase.length = 0
  marked.length = 0
  blockedError = null
  rows = [
    tx('in-new', 100, 'new'),
    tx('out-new', -50, 'new'),
    tx('in-matched', 100, 'matched', 100),
    tx('in-ignored', 100, 'ignored'),
    tx('in-partial', 100, 'new', 40), // częściowo rozliczona ręcznie — nie ruszamy
  ]
  guard.mockReset()
})

describe('rematchUnmatched', () => {
  it('dopasowuje tylko nierozliczone operacje tej firmy', async () => {
    const { rematchUnmatched } = await import('@/lib/bank/save')
    const r = await rematchUnmatched('A', 'u1')
    expect(filters['bank_transactions.company_id']).toBe('A')
    expect(filters['bank_transactions.status']).toBe('new')
    expect(applied).toEqual(['in-new'])
    expect(appliedPurchase).toEqual(['out-new'])
    expect(r).toMatchObject({ checked: 2, incoming: 1, outgoing: 1, matched: 1, matched_purchases: 1, warnings: [] })
    // znaczek „dopasowane automatycznie”
    expect(marked.sort()).toEqual(['in-new', 'out-new'])
  })

  it('pomija operacje, przy których ktoś cofnął dopasowanie', async () => {
    rows[0].auto_match_blocked = true
    const { rematchUnmatched } = await import('@/lib/bank/save')
    const r = await rematchUnmatched('A', 'u1')
    expect(applied).toEqual([])
    expect(appliedPurchase).toEqual(['out-new'])
    expect(r).toMatchObject({ checked: 1 })
  })
})

describe('SEC-34: nieudany odczyt znacznika „nie dopasowuj”', () => {
  it('błąd bazy przerywa przebieg – nic nie zostaje dopasowane', async () => {
    rows[0].auto_match_blocked = true
    blockedError = { message: 'canceling statement due to statement timeout' }
    const { rematchUnmatched } = await import('@/lib/bank/save')
    await expect(rematchUnmatched('A', 'u1')).rejects.toThrow('timeout')
    expect(applied).toEqual([])
    expect(appliedPurchase).toEqual([])
  })
  it('baza bez tej kolumny: dopasowanie działa jak dawniej', async () => {
    blockedError = { message: 'column bank_transactions.auto_match_blocked does not exist' }
    const { rematchUnmatched } = await import('@/lib/bank/save')
    expect(await rematchUnmatched('A', 'u1')).toMatchObject({ matched: 1, matched_purchases: 1 })
  })
})

describe('POST /api/invoicing/bank/rematch', () => {
  const post = (body: unknown) =>
    new NextRequest(new URL('https://x/api/invoicing/bank/rematch'), { method: 'POST', body: JSON.stringify(body) })

  it('wymaga uprawnienia finance do wskazanej firmy', async () => {
    guard.mockResolvedValue({ error: NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 }) })
    const { POST } = await import('@/app/api/invoicing/bank/rematch/route')
    const res = await POST(post({ company_id: 'B' }))
    expect(res.status).toBe(403)
    expect(guard).toHaveBeenCalledWith('B', 'bank', undefined, undefined, true)
    expect(applied).toEqual([])
  })

  it('zwraca podsumowanie po dopasowaniu', async () => {
    guard.mockResolvedValue({ user: { id: 'u1' } })
    const { POST } = await import('@/app/api/invoicing/bank/rematch/route')
    const res = await POST(post({ company_id: 'A' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ checked: 2, matched: 1, matched_purchases: 1 })
  })
})
