import { describe, it, expect, vi } from 'vitest'

/**
 * Faktury za pakiety MiSK: szkic usunięty w Sprzedaży zostawiał znacznik miesiąca z invoice_id = null
 * (ON DELETE SET NULL, skrypt 406), a „Przygotuj” pomijało firmę („faktura za ten miesiąc już przygotowana”)
 * – miesiąc nigdy nie był rozliczony. Audyt 16.12.2026 (DB F2): przed liczeniem „gotowych” znaczniki bez faktury
 * są zdejmowane. Znaczniki z fakturą zostają (ochrona przed podwójną fakturą).
 */
const calls: { table: string; op: string; args: unknown[] }[] = []

vi.mock('@/lib/billing/seller', () => ({ billingCompany: async () => ({ id: 'goldfish' }) }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      for (const op of [
        'select',
        'eq',
        'neq',
        'is',
        'in',
        'order',
        'limit',
        'range',
        'delete',
        'contains',
        'not',
        'maybeSingle',
        'single',
      ])
        q[op] = (...args: unknown[]) => (calls.push({ table, op, args }), q)
      q.then = (res: (v: unknown) => void) => res({ data: [], error: null })
      return q
    },
  }),
}))

describe('preparePackageInvoices: miesiąc z usuniętym szkicem faktury', () => {
  it('zdejmuje tylko znaczniki bez faktury, tylko z tego miesiąca, przed odczytem „gotowych”', async () => {
    const { preparePackageInvoices } = await import('@/lib/service-panel/packages')
    await preparePackageInvoices('2026-12', 'op1')
    const mpi = calls.filter(c => c.table === 'misk_package_invoices')
    const del = mpi.findIndex(c => c.op === 'delete')
    expect(del).toBeGreaterThanOrEqual(0)
    const after = mpi.slice(del + 1, del + 3)
    expect(after).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ op: 'eq', args: ['month', '2026-12'] }),
        expect.objectContaining({ op: 'is', args: ['invoice_id', null] }),
      ]),
    )
    const firstSelect = mpi.findIndex(c => c.op === 'select')
    expect(del).toBeLessThan(firstSelect)
  })
})
