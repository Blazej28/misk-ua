/** Kwoty w walucie ksiąg (kolumny *_pln) w UA to hrywna: UAH bez przeliczenia, złoty i inne waluty po kursie. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

describe.skipIf(!DB_URL)('kwoty faktur w hrywnie', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('faktura w UAH bez zmian, faktura w PLN po kursie', async () => {
    const { companyId } = await seedCompany(db)
    const add = async (currency: string, rate: number | null) =>
      (
        await db.query<{ net: number; gross: number }>(
          `insert into sales_invoices (company_id, status, issue_date, currency, exchange_rate, net_total, vat_total, gross_total)
           values ($1, 'issued', '2026-05-10', $2, $3, 100, 20, 120)
           returning net_pln::float8 as net, gross_pln::float8 as gross`,
          [companyId, currency, rate],
        )
      ).rows[0]
    expect(await add('UAH', null)).toEqual({ net: 100, gross: 120 })
    expect(await add('PLN', 11.5)).toEqual({ net: 1150, gross: 1380 })
  })
})
