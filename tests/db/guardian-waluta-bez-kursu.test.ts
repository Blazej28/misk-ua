import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// wystawiona faktura sprzedaży w walucie obcej musi mieć kurs (migracja 371).
// Bez kursu net_pln = kwota w walucie liczona jak złotówki.

describe.skipIf(!DB_URL)('faktura walutowa bez kursu', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const insert = (companyId: string, status: string, rate: number | null, currency = 'EUR') =>
    db.query<{ id: string; net_pln: string }>(
      "insert into sales_invoices (company_id, status, kind, currency, exchange_rate, net_total, vat_total, gross_total) values ($1, $2, 'VAT', $3, $4, 1000, 230, 1230) returning id, net_pln",
      [companyId, status, currency, rate],
    )

  it('wystawiona faktura EUR bez kursu nie zapisze się (ani wprost, ani przez wystawienie szkicu)', async () => {
    const { companyId } = await seedCompany(db)
    await expect(insert(companyId, 'issued', null)).rejects.toThrow(/без курсу/)
    const draft = await insert(companyId, 'draft', null)
    await expect(
      db.query("update sales_invoices set status = 'issued' where id = $1", [draft.rows[0].id]),
    ).rejects.toThrow(/без курсу/)
  })

  it('faktura EUR z kursem i faktura UAH zapisują się jak dotąd', async () => {
    const { companyId } = await seedCompany(db)
    const eur = await insert(companyId, 'issued', 4.25)
    expect(Number(eur.rows[0].net_pln)).toBe(4250)
    const pln = await insert(companyId, 'issued', null, 'UAH')
    expect(Number(pln.rows[0].net_pln)).toBe(1000)
  })

  it('stara wystawiona faktura bez kursu (sprzed migracji) nie blokuje zmiany statusu KSeF ani płatności', async () => {
    const { companyId } = await seedCompany(db)
    const c = await db.connect()
    let id: string
    try {
      await c.query('begin')
      await c.query("set local session_replication_role = 'replica'")
      const r = await c.query<{ id: string }>(
        "insert into sales_invoices (company_id, status, kind, currency, net_total, vat_total, gross_total) values ($1, 'issued', 'VAT', 'EUR', 1000, 230, 1230) returning id",
        [companyId],
      )
      id = r.rows[0].id
      await c.query('commit')
    } finally {
      c.release()
    }
    const upd = await db.query(
      "update sales_invoices set ksef_status = 'error', payment_status = 'paid', paid_amount = 1230 where id = $1",
      [id!],
    )
    expect(upd.rowCount).toBe(1)
    await expect(db.query('update sales_invoices set net_total = 1 where id = $1', [id!])).rejects.toThrow(/без курсу/)
  })
})
