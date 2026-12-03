import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { collectRcaPersons } from '@/lib/zus/employer-data'

/** Prosty klient: każde zapytanie do tabeli zwraca przygotowane wiersze (filtry ignorowane). */
function fake(tables: Record<string, unknown[]>): SupabaseClient {
  const q = (rows: unknown[]) => {
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'gte', 'lt', 'in']) chain[m] = () => chain
    chain.then = (res: (v: { data: unknown[] }) => unknown) => Promise.resolve({ data: rows }).then(res)
    return chain
  }
  return { from: (t: string) => q(tables[t] ?? []) } as unknown as SupabaseClient
}

const worker = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  first_name: 'Jan',
  last_name: `Nowak${id}`,
  pesel: '92071312351',
  birth_date: '1992-07-13',
  contract_type: 'civil_law',
  contract_start: '2026-01-01',
  contract_end: null,
  hourly_rate: 31.4,
  pit2: true,
  sickness_insurance: false,
  student: false,
  ...extra,
})
const row = (worker_id: string, hours: number) => ({ worker_id, hours, mode: 'full', absences: '', start_time: '08:00', max_daily: 8 })

describe('Osoby do RCA z list płac i rachunków', () => {
  it('rachunki zlecenia, pracownik z listy płac, student pominięty', async () => {
    const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
    const sb = fake({
      payroll_lists: [{ id: 'l1' }],
      payroll_entries: [{ employee_id: 'e1', contract_id: 'c1', contract_type: 'employment_contract', gross_salary: 6000, bonuses: 0, other_earnings: 0, zus_employee: 822.6 }],
      employees: [{ id: 'e1', first_name: 'Ewa', last_name: 'Kowalska', pesel: '85010112348' }],
      employment_contracts: [{ id: 'c1', hours_per_week: 20 }],
      attendance_months: [{ period: '2026-11', issue_date: '2026-12-10', rows: [row(ids[0], 160), row(ids[1], 80), row(ids[2], 80)] }],
      attendance_workers: [
        worker(ids[0]),
        worker(ids[1], { pesel: '60071112355', birth_date: '1960-07-11' }),
        worker(ids[2], { pesel: '06280712341', birth_date: '2006-08-07', student: true }),
      ],
    })
    const { persons, warnings } = await collectRcaPersons(sb, 'x', '2026-12', { accidentRatePct: 1.67, minWage: 4806 })
    expect(persons.map(p => p.titleCode).sort()).toEqual(['0110', '0411', '0411'])
    const emp = persons.find(p => p.titleCode === '0110')!
    expect(emp.workTime).toEqual({ num: 1, den: 2 })
    expect(emp.ub.chorobowa).toBe(147)
    expect(warnings).toEqual([])
    const full = persons.find(p => p.lastName === `Nowak${ids[0]}`)!
    expect(full.pensionBase).toBe(5024)
    expect(full.ub).toEqual({ emerytalna: 490.34, rentowa: 75.36, chorobowa: 0, wypadkowa: 0 })
    expect(full.fp).toBe(123.09)
    // 60+ mężczyzna: bez FP i FGŚP; podstawa poniżej minimalnej
    const older = persons.find(p => p.lastName === `Nowak${ids[1]}`)!
    expect(older.fp).toBe(0)
    expect(older.fgsp).toBe(0)
  })
})
