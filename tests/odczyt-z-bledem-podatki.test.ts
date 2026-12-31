/**
 * Audyt 29.12.2026, PERF-04, PERF-05, PERF-08: awaria odczytu bazy nie może wyglądać jak „brak danych”
 * (zera w PIT-4R, KEDU bez pracowników, zapłacony podatek jako niezapłacony, nadwyżka VAT 0, zamknięty rok z buforem).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => db }))
vi.mock('@/lib/auth/company-access', async o => ({
  ...((await o()) as object),
  requireCompanyAccess: async () => ({ access: { user: { id: 'U' }, permissions: ['finance'] } }),
  requireAccountantPanel: async () => ({ user: { id: 'U' }, scope: null }),
}))
vi.mock('@/lib/office/server', async o => ({ ...((await o()) as object), inScope: () => true }))
vi.mock('@/lib/tax/access', () => ({ isAccountantFor: () => true, isChiefAccountantFor: () => true }))

import { collectRcaPersons } from '@/lib/zus/employer-data'
import { collectIwaMonths } from '@/lib/zus/iwa-data'
import { buildPayerYear } from '@/lib/payer/declarations'
import { recomputeObligations } from '@/lib/tax/payments'
import { suggestedCarryOver } from '@/lib/jpk/jpk-service'
import { assertRead } from '@/lib/db-missing'
import { POST as ksiegowosc } from '@/app/api/ksiegowosc/route'
import { POST as roczne } from '@/app/api/ksiegowosc/roczne/route'

const TIMEOUT = { code: '57014', message: 'canceling statement due to statement timeout' }
/** Awaria odczytu wskazanej tabeli (wszystkie kolejne albo tylko pierwsze `times`). */
const failRead = (table: string, times = Infinity) => {
  let left = times
  db.failWhen(o => (o.table === table && o.op === 'select' && left-- > 0 ? TIMEOUT : null))
}
const sb = () => db as unknown as SupabaseClient

beforeEach(() => {
  db = new ChaosDb()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('listy płac', () => {
  beforeEach(() => {
    db.rows('payroll_lists').push({
      id: 'l1',
      company_id: 'c',
      status: 'approved',
      payment_date: '2026-11-10',
      pay_period_end: '2026-10-31',
    })
    db.rows('payroll_entries').push({
      id: 'p1',
      payroll_list_id: 'l1',
      employee_id: 'e1',
      contract_id: 'k1',
      contract_type: 'employment_contract',
      gross_salary: 6000,
      bonuses: 0,
      other_earnings: 0,
      zus_employee: 822.6,
      pit_tax: 400,
      health_insurance: 465,
    })
    db.rows('employees').push({ id: 'e1', company_id: 'c', first_name: 'Ewa', last_name: 'Test', pesel: '85010112348' })
    db.rows('employment_contracts').push({ id: 'k1', company_id: 'c', hours_per_week: 40 })
  })
  const opts = { accidentRatePct: 1.67, minWage: 4806 }

  it('bez awarii: osoba jest w RCA i w PIT-4R', async () => {
    expect((await collectRcaPersons(sb(), 'c', '2026-11', opts)).persons).toHaveLength(1)
    expect((await buildPayerYear('c', 2026)).pit4r[10].total).toBe(400)
  })

  it.each(['payroll_lists', 'payroll_entries', 'employees', 'employment_contracts', 'attendance_months'])(
    'KEDU: awaria odczytu %s przerywa zamiast oddać listę bez osób',
    async table => {
      failRead(table)
      await expect(collectRcaPersons(sb(), 'c', '2026-11', opts)).rejects.toThrow(/Nie udało się odczytać/)
    },
  )

  it.each(['payroll_lists', 'payroll_entries', 'employees'])('PIT-4R: awaria odczytu %s przerywa', async table => {
    failRead(table)
    await expect(buildPayerYear('c', 2026)).rejects.toThrow(/Nie udało się odczytać/)
  })

  it.each(['payroll_lists', 'absences'])('ZUS IWA: awaria odczytu %s nie liczy miesiąca jako 0 osób', async table => {
    failRead(table)
    await expect(collectIwaMonths(sb(), 'c', 2026, { ownerInsured: false })).rejects.toThrow(/Nie udało się odczytać/)
  })
})

describe('zapłacony podatek', () => {
  beforeEach(() => {
    db.rows('tax_obligations').push({
      id: 'o',
      company_id: 'c',
      month: '2026-11',
      tax_type: 'VAT',
      amount: 5000,
      paid_amount: 5000,
      due_date: '2026-12-28',
      sent_at: '2026-12-10',
      status: 'paid',
    })
    db.rows('tax_obligation_payments').push({ id: 'x', obligation_id: 'o', amount: 5000, payment_date: '2026-12-20' })
  })

  it('awaria odczytu wpłat nie zapisuje niczego', async () => {
    failRead('tax_obligation_payments')
    await expect(recomputeObligations(['o'])).rejects.toThrow()
    expect(db.rows('tax_obligations')[0]).toMatchObject({ status: 'paid', paid_amount: 5000 })
    expect(db.log.filter(l => l.op === 'update')).toHaveLength(0)
  })

  it('jedna chwilowa awaria: druga próba przelicza poprawnie', async () => {
    failRead('tax_obligation_payments', 1)
    await recomputeObligations(['o'])
    expect(db.rows('tax_obligations')[0]).toMatchObject({ status: 'paid', paid_amount: 5000 })
  })
})

describe('JPK i zamknięcie roku', () => {
  it('nadwyżka VAT z poprzedniego okresu: awaria przerywa zamiast wpisać 0', async () => {
    db.rows('jpk_files').push({
      id: 'j',
      company_id: 'c',
      year: 2026,
      month: 10,
      has_declaration: true,
      excess: 12345,
      refund: false,
      created_at: '2026-11-20',
    })
    expect(await suggestedCarryOver('c', 'M', 2026, 11)).toBe(12345)
    failRead('jpk_files')
    await expect(suggestedCarryOver('c', 'M', 2026, 11)).rejects.toThrow(/Nie udało się odczytać/)
  })

  const call = (h: typeof ksiegowosc, body: object) =>
    h(
      new NextRequest('http://x/api', {
        method: 'POST',
        body: JSON.stringify({ company_id: 'c', year: 2026, ...body }),
      }),
    )

  it('zamknięcie roku: nie da się sprawdzić bufora → 503 i rok zostaje otwarty', async () => {
    failRead('gl_entries')
    const res = await call(ksiegowosc, { action: 'close_year' })
    expect(res.status).toBe(503)
    expect(db.rows('gl_fiscal_years').filter(y => y.status === 'closed')).toEqual([])
    expect(db.log.filter(l => l.table === 'gl_fiscal_years' && l.op === 'update')).toEqual([])
  })

  it.each(['closing_entry', 'opening_balance'])('%s: nie da się sprawdzić bufora → 503', async action => {
    // Pierwszy odczyt gl_entries szuka istniejącego dekretu, drugi liczy bufor
    let n = 0
    db.failWhen(o => (o.table === 'gl_entries' && o.op === 'select' && ++n > 1 ? TIMEOUT : null))
    const res = await call(roczne, { action })
    expect(res.status).toBe(503)
    expect(db.log.filter(l => l.table === 'gl_entries' && l.op === 'insert')).toEqual([])
  })
})

it('brak tabeli w starszej bazie nie przerywa, inny błąd tak', () => {
  expect(() => assertRead('x', { error: { code: '42P01', message: 'relation "x" does not exist' } })).not.toThrow()
  expect(() => assertRead('x', { error: null }, null)).not.toThrow()
  expect(() => assertRead('x', { error: TIMEOUT })).toThrow()
})
