import { beforeEach, describe, expect, it, vi } from 'vitest'

// cofnięcie (albo przywrócenie) operacji z wpłatą przelicza status i kwotę zapłaconą faktury.
// „Wyczyść historię” idzie funkcją bazy, która zapisuje ślad. Atrapa bazy, dane syntetyczne.

type Row = Record<string, unknown>
let logRows: Row[] = []
let payments: Row[] = []
const rpcCalls: [string, Row][] = []
const recalc = vi.fn(async (_ref: unknown) => null)

function query(table: string) {
  // Filtr po nazwie tabeli z dziennika (table_name), żeby wpłaty faktur i zapłaty podatków się nie mieszały
  let tables: unknown[] | null = null
  const byTable = (c: string, v: unknown[]) => (c === 'table_name' && (tables = v), q)
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (c: string, v: unknown) => byTable(c, [v]),
    in: (c: string, v: unknown[]) => byTable(c, v),
    order: () => q,
    range: () => q,
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve({
        data:
          table === 'company_activity_log'
            ? logRows.filter(r => !tables || tables.includes(r.table_name ?? 'sales_invoice_payments'))
            : table === 'tax_obligation_payments'
              ? payments
              : [],
        error: null,
      }).then(res),
  }
  return q
}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => query(t),
    rpc: async (name: string, args: Row) => (rpcCalls.push([name, args]), { data: 1, error: null }),
  }),
}))
vi.mock('@/lib/invoicing/payments', () => ({ recalcPayments: (ref: unknown) => recalc(ref) }))

const recompute = vi.fn(async (_ids: string[]) => undefined)
vi.mock('@/lib/tax/payments', () => ({ recomputeObligations: (ids: string[]) => recompute(ids) }))

import { clearHistory, restoreOps, undoOps } from '@/lib/activity-log/server'

beforeEach(() => {
  logRows = []
  rpcCalls.length = 0
  recalc.mockClear()
  recompute.mockClear()
  payments = []
})

describe('cofnięcie wpłaty przelicza fakturę', () => {
  it('„Cofnij” operacji, która dodała wpłatę → recalcPayments faktury', async () => {
    logRows = [{ old_data: null, new_data: { id: 'pay-1', invoice_id: 'inv-1', amount: 123 } }]
    await undoOps('co-1', 'u-1', ['op-15'])
    expect(rpcCalls[0][0]).toBe('misk_undo_ops')
    expect(recalc).toHaveBeenCalledWith({ source: 'app', id: 'inv-1' })
  })

  it('„Przywróć” w historii (wpłata do faktury z KSeF) → przeliczenie tej faktury', async () => {
    logRows = [{ old_data: { id: 'pay-2', ksef_invoice_id: 'k-1' }, new_data: null }]
    await restoreOps('co-1', 'owner-1', ['op-16'])
    expect(recalc).toHaveBeenCalledWith({ source: 'ksef', id: 'k-1' })
  })

  it('operacja bez wpłat – bez przeliczania', async () => {
    await undoOps('co-1', 'u-1', ['op-17'])
    expect(recalc).not.toHaveBeenCalled()
  })
})

describe('cofnięcie zapłaty podatku przelicza zobowiązanie (audyt SEC-13)', () => {
  it('przepięcie przelewu → oba zobowiązania', async () => {
    logRows = [
      { table_name: 'tax_obligation_payments', old_data: { obligation_id: 'ob-1' }, new_data: null },
      { table_name: 'tax_obligation_payments', old_data: null, new_data: { obligation_id: 'ob-2' } },
    ]
    await undoOps('co-1', 'u-1', ['op-20'])
    expect(recompute).toHaveBeenCalledWith(['ob-1', 'ob-2'])
  })

  it('operacja sprzed migracji (bez zapłaty w dzienniku) → zobowiązanie z przypisanym przelewem', async () => {
    logRows = [{ table_name: 'tax_obligations', row_key: 'ob-3', old_data: {}, new_data: {} }]
    payments = [{ obligation_id: 'ob-3' }]
    await restoreOps('co-1', 'owner-1', ['op-21'])
    expect(recompute).toHaveBeenCalledWith(['ob-3'])
  })

  it('zmiana podatku bez zapłat → bez przeliczania (ręczny status zostaje)', async () => {
    logRows = [{ table_name: 'tax_obligations', row_key: 'ob-4', old_data: {}, new_data: {} }]
    await undoOps('co-1', 'u-1', ['op-22'])
    expect(recompute).not.toHaveBeenCalled()
  })
})

describe('czyszczenie historii', () => {
  it('idzie funkcją bazy misk_clear_activity_history ze śladem (kto, opis)', async () => {
    const n = await clearHistory('co-1', '2026-01-01T00:00:00Z', { actor: 'owner-1', label: 'Wyczyszczono' })
    expect(n).toBe(1)
    expect(rpcCalls[0]).toEqual([
      'misk_clear_activity_history',
      { p_company: 'co-1', p_before: '2026-01-01T00:00:00Z', p_actor: 'owner-1', p_label: 'Wyczyszczono' },
    ])
  })
})
