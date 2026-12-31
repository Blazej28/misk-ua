import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 486 (audyt Billing Chaos 22.12.2026, CH-B02/B03): jeden stan na termin harmonogramu, powiązanie faktury z miesiącem.

describe.skipIf(!DB_URL)('okresy faktur cyklicznych biura', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(10)
  })
  afterAll(() => db?.end())

  const schedule = async () => {
    const { companyId } = await seedCompany(db)
    const { rows } = await db.query<{ id: string }>(
      "insert into recurring_invoices (company_id, name, next_run) values ($1, 'Usługi', '2026-12-01') returning id",
      [companyId],
    )
    return { companyId, id: rows[0].id }
  }
  const upsert = (s: { companyId: string; id: string }, status: string) =>
    db.query(
      `insert into recurring_invoice_periods (recurring_id, run_date, company_id, status, months)
       values ($1, '2026-12-01', $2, $3, '{2026-11}')
       on conflict (recurring_id, run_date) do update set status = excluded.status`,
      [s.id, s.companyId, status],
    )

  it('równoległe zapisy tego samego terminu dają jeden wiersz', async () => {
    const s = await schedule()
    await Promise.all(Array.from({ length: 8 }, () => upsert(s, 'skipped_zero')))
    const { rows } = await db.query('select status from recurring_invoice_periods where recurring_id = $1', [s.id])
    expect(rows).toEqual([{ status: 'skipped_zero' }])
  })

  it('nieznany stan jest odrzucany, a usunięcie harmonogramu usuwa jego okresy', async () => {
    const s = await schedule()
    await expect(upsert(s, 'cos')).rejects.toMatchObject({ code: '23514' })
    await upsert(s, 'invoiced')
    await db.query('delete from recurring_invoices where id = $1', [s.id])
    const { rowCount } = await db.query('select 1 from recurring_invoice_periods where recurring_id = $1', [s.id])
    expect(rowCount).toBe(0)
  })

  it('usunięty szkic zostawia historię okresu bez faktury', async () => {
    const s = await schedule()
    const { rows } = await db.query<{ id: string }>(
      "insert into sales_invoices (company_id, status, service_client_id, service_months) values ($1, 'draft', 'k', '{2026-11}') returning id",
      [s.companyId],
    )
    await upsert(s, 'invoiced')
    await db.query('update recurring_invoice_periods set invoice_id = $1 where recurring_id = $2', [rows[0].id, s.id])
    await db.query('delete from sales_invoices where id = $1', [rows[0].id])
    const r = await db.query('select status, invoice_id from recurring_invoice_periods where recurring_id = $1', [s.id])
    expect(r.rows).toEqual([{ status: 'invoiced', invoice_id: null }])
  })

  it('zalogowany użytkownik nie czyta tabeli wprost', async () => {
    const { rows } = await db.query(
      "select has_table_privilege('authenticated', 'public.recurring_invoice_periods', 'select') as a, has_table_privilege('anon', 'public.recurring_invoice_periods', 'select') as b",
    )
    expect(rows[0]).toEqual({ a: false, b: false })
  })
})
