import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// zamkniętego miesiąca ksiąg nie można otworzyć usunięciem wiersza gl_periods (migracja 344)

describe.skipIf(!DB_URL)('zamknięty miesiąc ksiąg', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('usunięcie zamkniętego miesiąca jest zablokowane, otwartego – dozwolone', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into gl_periods (company_id, period, status) values ($1, '2026-11', 'closed'), ($1, '2026-12', 'open')",
      [companyId],
    )
    await expect(
      db.query("delete from gl_periods where company_id = $1 and period = '2026-11'", [companyId]),
    ).rejects.toThrow(/Zamkniętego miesiąca/)
    const open = await db.query("delete from gl_periods where company_id = $1 and period = '2026-12'", [companyId])
    expect(open.rowCount).toBe(1)
  })

  it('usunięcie firmy kasuje też jej zamknięte miesiące (kaskada)', async () => {
    const { companyId } = await seedCompany(db)
    await db.query("insert into gl_periods (company_id, period, status) values ($1, '2026-10', 'closed')", [companyId])
    await db.query('delete from company_users where company_id = $1', [companyId])
    await db.query('delete from companies where id = $1', [companyId])
    const { rows } = await db.query('select count(*)::int as n from gl_periods where company_id = $1', [companyId])
    expect(rows[0].n).toBe(0)
  })
})
