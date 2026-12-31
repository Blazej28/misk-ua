import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// zamkniętego roku ksiąg nie można otworzyć usunięciem wiersza gl_fiscal_years (migracja 370)

describe.skipIf(!DB_URL)('zamknięty rok ksiąg', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const year = (companyId: string, y: number, status: string) =>
    db.query(
      'insert into gl_fiscal_years (company_id, year, start_date, end_date, status) values ($1, $2, make_date($2, 1, 1), make_date($2, 12, 31), $3)',
      [companyId, y, status],
    )

  it('usunięcie zamkniętego roku jest zablokowane, a zapis do niego dalej niemożliwy', async () => {
    const { companyId } = await seedCompany(db)
    await year(companyId, 2025, 'closed')
    await expect(
      db.query('delete from gl_fiscal_years where company_id = $1 and year = 2025', [companyId]),
    ).rejects.toThrow(/Zamkniętego roku/)
    await expect(
      db.query(
        "insert into gl_entries (company_id, year, journal, doc_number, doc_date, booking_date, description) values ($1, 2025, 'PK', 'x', '2025-05-05', '2025-05-05', 'x')",
        [companyId],
      ),
    ).rejects.toThrow(/zamknięty/)
  })

  it('usunięcie otwartego roku jest dozwolone', async () => {
    const { companyId } = await seedCompany(db)
    await year(companyId, 2026, 'open')
    const r = await db.query('delete from gl_fiscal_years where company_id = $1 and year = 2026', [companyId])
    expect(r.rowCount).toBe(1)
  })

  it('usunięcie firmy kasuje też jej zamknięte lata (kaskada)', async () => {
    const { companyId } = await seedCompany(db)
    await year(companyId, 2024, 'closed')
    await db.query('delete from company_users where company_id = $1', [companyId])
    await db.query('delete from companies where id = $1', [companyId])
    const { rows } = await db.query('select count(*)::int as n from gl_fiscal_years where company_id = $1', [companyId])
    expect(rows[0].n).toBe(0)
  })
})
