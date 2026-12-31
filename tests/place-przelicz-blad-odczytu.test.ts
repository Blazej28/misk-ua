/**
 * Audyt architektury 20.12.2026 A-05: chwilowy błąd odczytu przy „Przelicz” listy płac nie może wyglądać
 * jak brak danych (nieobecności, premii, poprzednich list) – przeliczenie przerywa się przed zapisem.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/auth/company-access', () => ({ requireRowCompanyAccess: vi.fn(async () => ({})) }))
vi.mock('@/lib/hr/access', () => ({
  requireHrAccessForPayroll: vi.fn(async () => ({ companyId: 'F', access: { user: { id: 'U' } } })),
}))

import { POST } from '@/app/api/hr/payroll/[id]/calculate/route'

const call = () =>
  POST(new NextRequest('https://x.test/api/hr/payroll/L/calculate', { method: 'POST' }), {
    params: Promise.resolve({ id: 'L' }),
  })

beforeEach(() => {
  db = new ChaosDb()
  db.rows('payroll_lists').push({ id: 'L', company_id: 'F', status: 'draft', pay_period_start: '2026-11-01' })
  db.rows('employment_contracts').push({
    id: 'C',
    company_id: 'F',
    employee_id: 'E',
    contract_type: 'employment_contract',
    salary_gross: 6000,
    start_date: '2026-01-01',
    is_active: true,
  })
  db.rows('employees').push({ id: 'E', company_id: 'F', first_name: 'Anna', last_name: 'Nowak' })
  db.rows('payroll_entries').push({ id: 'P', payroll_list_id: 'L', employee_id: 'E', contract_id: 'C', bonuses: 500 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('SEC-31: lista zatwierdzona w trakcie przeliczania', () => {
  it('zatwierdzenie zostaje, sumy zgadzają się z nowymi wpisami, a ekran dostaje 409', async () => {
    db.defineRpc('misk_replace_payroll_entries', () => {
      // księgowa zatwierdza zaraz po podmianie wpisów
      db.rows('payroll_lists')[0].status = 'approved_by_accountant'
      return 1
    })
    const res = await call()
    expect(db.rows('payroll_lists')[0].status).toBe('approved_by_accountant')
    expect(Number(db.rows('payroll_lists')[0].total_gross)).toBe(6500)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/zatwierdził/)
  })
  it('bez wyścigu: lista policzona', async () => {
    db.defineRpc('misk_replace_payroll_entries', () => 1)
    expect((await call()).status).toBe(200)
    expect(db.rows('payroll_lists')[0].status).toBe('calculated')
  })
})

describe('„Przelicz” listę płac przy błędzie odczytu', () => {
  for (const table of ['absences', 'payroll_entries', 'employees', 'zus_client_settings', 'legal_params']) {
    it(`błąd odczytu ${table} → 503, lista bez zmian`, async () => {
      db.failWhen(o => o.table === table && o.op === 'select')
      const res = await call()
      expect(res.status).toBe(503)
      expect((await res.json()).error).toMatch(/Lista nie została zmieniona/)
      expect(db.log.some(o => o.table === 'payroll_entries' && o.op !== 'select')).toBe(false)
      expect(db.log.some(o => o.op === 'rpc')).toBe(false)
      expect(db.rows('payroll_entries')).toHaveLength(1)
    })
  }
})
