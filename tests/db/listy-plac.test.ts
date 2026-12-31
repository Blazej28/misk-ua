import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Przegląd architektury, etap 2.7: zapis pozycji listy płac jedną funkcją w transakcji
// (misk_replace_payroll_entries) – równoległe zapisy nie zostawiają mieszanki starych i nowych pozycji.

describe.skipIf(!DB_URL)('listy płac w bazie', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(10)
  })
  afterAll(() => db?.end())

  async function list(companyId: string) {
    const { rows } = await db.query<{ id: string }>(
      "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end) values ($1, 'Grudzień', '2026-12-01', '2026-12-31') returning id",
      [companyId],
    )
    return rows[0].id
  }
  // Pracownicy firmy (pozycje list płac wskazują na nich kluczem obcym)
  const staff = new Map<string, string[]>()
  async function employees(companyId: string, n: number) {
    const have = staff.get(companyId) ?? []
    while (have.length < n) {
      const { rows } = await db.query<{ id: string }>(
        "insert into employees (company_id, first_name, last_name) values ($1, 'Jan', 'Testowy') returning id",
        [companyId],
      )
      have.push(rows[0].id)
    }
    staff.set(companyId, have)
    return have.slice(0, n)
  }
  const entries = async (companyId: string, n: number) =>
    JSON.stringify((await employees(companyId, n)).map(id => ({ company_id: companyId, employee_id: id })))

  it('zamienia wszystkie pozycje naraz', async () => {
    const { companyId } = await seedCompany(db)
    const id = await list(companyId)
    await db.query('select misk_replace_payroll_entries($1, $2::jsonb)', [id, await entries(companyId, 4)])
    const r = await db.query<{ n: number }>('select misk_replace_payroll_entries($1, $2::jsonb) as n', [
      id,
      await entries(companyId, 2),
    ])
    expect(Number(r.rows[0].n)).toBe(2)
    const { rows } = await db.query('select count(*)::int as n from payroll_entries where payroll_list_id = $1', [id])
    expect(rows[0].n).toBe(2)
  })

  it('równoległe zapisy: zostaje dokładnie jeden komplet', async () => {
    const { companyId } = await seedCompany(db)
    const id = await list(companyId)
    const sizes = [3, 5, 7, 9]
    const payloads = []
    for (const n of sizes) payloads.push(await entries(companyId, n))
    await Promise.all(payloads.map(p => db.query('select misk_replace_payroll_entries($1, $2::jsonb)', [id, p])))
    const { rows } = await db.query('select count(*)::int as n from payroll_entries where payroll_list_id = $1', [id])
    expect(sizes).toContain(rows[0].n)
  })

  it('nieistniejąca lista – błąd, nic nie zapisane', async () => {
    const { companyId } = await seedCompany(db)
    await expect(
      db.query('select misk_replace_payroll_entries(gen_random_uuid(), $1::jsonb)', [await entries(companyId, 1)]),
    ).rejects.toThrow(/Nie ma listy płac/)
  })
})
