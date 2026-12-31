import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { computeSickLeave } from '@/lib/hr/sickness-server'

type Row = Record<string, unknown>
function db(tables: Record<string, Row[]>): SupabaseClient {
  const from = (t: string) => {
    const f: ((r: Row) => boolean)[] = []
    const rows = () => (tables[t] ?? []).filter(r => f.every(x => x(r)))
    const c: Record<string, unknown> = {}
    for (const k of ['select', 'order', 'limit', 'range', 'neq']) c[k] = () => c
    c.eq = (k: string, v: unknown) => (f.push(r => r[k] === v), c)
    c.in = (k: string, v: unknown[]) => (f.push(r => v.includes(r[k])), c)
    c.gte = (k: string, v: string) => (f.push(r => String(r[k]) >= v), c)
    c.lt = (k: string, v: string) => (f.push(r => String(r[k]) < v), c)
    c.maybeSingle = async () => ({ data: rows()[0] ?? null })
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok)
    return c
  }
  return { from } as unknown as SupabaseClient
}
const abs = (
  id: string,
  rsa_code: string,
  start_date: string,
  end_date: string,
  days_count: number,
  status = 'approved',
) => ({
  id,
  company_id: 'c',
  employee_id: 'e',
  type: 'sick_leave',
  rsa_code,
  start_date,
  end_date,
  days_count,
  status,
})
const calc = (absences: Row[], from: string, to: string) =>
  computeSickLeave(
    db({
      employees: [{ id: 'e', company_id: 'c', birth_date: '1990-05-05', hire_date: '2020-01-01' }],
      employment_contracts: [{ employee_id: 'e', salary_gross: 9000 }],
      absences,
    }),
    { companyId: 'c', employeeId: 'e', from, to, cause: 'standard' },
  )
const codes = async (a: Row[], from: string, to: string) =>
  (await calc(a, from, to))!.parts.map(p => `${p.code} ${p.from}..${p.to} ${p.paidBy}`)
const y2026 = [abs('a', '331', '2026-10-26', '2026-11-27', 33), abs('b', '313', '2026-11-28', '2026-12-31', 34)]

describe('kolejne zwolnienie od 1 stycznia', () => {
  it('ciągłość z zasiłkiem 31 grudnia: dalej zasiłek 313', async () => {
    expect(await codes(y2026, '2027-01-01', '2027-01-20')).toEqual(['313 2027-01-01..2027-01-20 zus'])
  })
  it('wyliczenie wyjaśnia ciąg dalszy zasiłku', async () => {
    expect((await calc(y2026, '2027-01-01', '2027-01-20'))!.waitingNote).toContain('ciąg dalszy zasiłku')
  })
  it('trzecie zwolnienie w tym samym ciągu też jest zasiłkiem', async () => {
    const a = [...y2026, abs('d', '313', '2027-01-01', '2027-01-20', 20)]
    expect(await codes(a, '2027-01-21', '2027-01-31')).toEqual(['313 2027-01-21..2027-01-31 zus'])
  })
  it('przerwa choćby jednego dnia: nowy limit 33 dni', async () => {
    expect(await codes(y2026, '2027-01-02', '2027-01-20')).toEqual(['331 2027-01-02..2027-01-20 payer'])
  })
  it('31 grudnia jeszcze wynagrodzenie chorobowe: nowy limit od 1 stycznia', async () => {
    expect(await codes([abs('a', '331', '2026-12-20', '2026-12-31', 12)], '2027-01-01', '2027-01-20')).toEqual([
      '331 2027-01-01..2027-01-20 payer',
    ])
  })
  it('odrzucony wpis nie tworzy ciągłości', async () => {
    expect(
      await codes([abs('b', '313', '2026-11-28', '2026-12-31', 34, 'rejected')], '2027-01-01', '2027-01-05'),
    ).toEqual(['331 2027-01-01..2027-01-05 payer'])
  })
})
