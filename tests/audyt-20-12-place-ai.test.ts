import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Pozostałości audytu architektury 20.12.2026: zamknięta lista płac nie jest nadpisywana (AR1-N06, N07),
// a nieodczytany limit AI przepuszcza tylko niewielką pulę wywołań (AR2-N03).

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/hr/accountant-payroll-ai', () => ({ readAccountantPayrollPdf: async () => null }))

import { importAccountantPayrollPdf } from '@/lib/hr/accountant-payroll-import'
import type { AccountantPayroll } from '@/lib/hr/accountant-payroll'
import { aiBudgetExceeded, resetAiBudgetCache, UNREADABLE_ALLOWANCE } from '@/lib/ai/budget'

const person = (name: string, gross: number, billNumber: string | null = null) => ({
  name,
  contract: 'employment_contract' as const,
  gross,
  zusEmployee: 0,
  health: 0,
  pit: 0,
  costs: 0,
  net: gross,
  toPay: gross,
  employerZus: 0,
  billNumber,
  billDate: null,
})
const doc = (kind: 'LP' | 'R', people: ReturnType<typeof person>[]): AccountantPayroll => ({
  isPayroll: true,
  kind,
  company: null,
  nip: null,
  number: 'LP 1/11/2026',
  title: null,
  period: '2026-11',
  paymentDate: null,
  people,
  totals: null,
  warnings: [],
})
const run = (read: AccountantPayroll) =>
  importAccountantPayrollPdf({
    companyId: 'c1',
    bytes: new Uint8Array([1]),
    fileName: 'lista.pdf',
    userId: 'u1',
    documentId: 'd1',
    read,
  })
const entries = (listId: string) => db.rows('payroll_entries').filter(e => e.payroll_list_id === listId)

describe('ponowny import listy płac z PDF', () => {
  beforeEach(() => {
    db = new ChaosDb()
    db.tables.companies = [{ id: 'c1', name: 'Firma', nip: '1' }]
  })

  it('zatwierdzona lista od księgowej jest zastępowana poprawioną, wypłacona nie', async () => {
    const first = await run(doc('LP', [person('Jan Kowalski', 100)]))
    if (!first.ok) throw new Error(first.error)
    const second = await run(doc('LP', [person('Jan Kowalski', 200)]))
    expect(second.ok && second.listId).toBe(first.listId)
    expect(entries(first.listId).map(e => e.gross_salary)).toEqual([200])

    db.rows('payroll_lists')[0].status = 'paid'
    const third = await run(doc('LP', [person('Jan Kowalski', 300)]))
    expect(third).toMatchObject({ ok: false, status: 409 })
    expect(entries(first.listId).map(e => e.gross_salary)).toEqual([200])
    expect(db.rows('payroll_lists')[0].status).toBe('paid')
  })

  it('nowy rachunek w miesiącu z wypłaconą listą rachunków trafia na kolejną listę, ten sam jest odrzucony', async () => {
    const first = await run(doc('R', [person('Jan Kowalski', 100, '1')]))
    if (!first.ok) throw new Error(first.error)
    db.rows('payroll_lists')[0].status = 'paid'
    const other = await run(doc('R', [person('Anna Nowak', 50, '2')]))
    if (!other.ok) throw new Error(other.error)
    expect(other.listName).toMatch(/cz\. 2$/)
    expect(entries(first.listId)).toHaveLength(1)
    expect(await run(doc('R', [person('Jan Kowalski', 999, '1')]))).toMatchObject({ ok: false, status: 409 })
  })

  it('nieudany zapis nowych pozycji zostawia stare', async () => {
    const first = await run(doc('LP', [person('Jan Kowalski', 100)]))
    if (!first.ok) throw new Error(first.error)
    db.failWhen(o => o.table === 'payroll_entries' && o.op === 'insert')
    expect((await run(doc('LP', [person('Jan Kowalski', 200)]))).ok).toBe(false)
    expect(entries(first.listId).map(e => e.gross_salary)).toEqual([100])
  })
})

describe('limit AI przy awarii bazy', () => {
  it(`przepuszcza najwyżej ${UNREADABLE_ALLOWANCE} wywołań w 10 minut, potem czeka na odczyt limitu`, async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    db = new ChaosDb()
    resetAiBudgetCache()
    db.failWhen(o => o.op === 'rpc')
    const now = 1_000_000_000_000
    for (let i = 0; i < UNREADABLE_ALLOWANCE; i++) expect(await aiBudgetExceeded('c1', now + i)).toBe(false)
    expect(await aiBudgetExceeded('c1', now + 1000)).toBe(true)
    expect(await aiBudgetExceeded('c1', now + 11 * 60_000)).toBe(false)
  })
})
