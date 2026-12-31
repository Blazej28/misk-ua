import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 485 (COMM-02): do jednej opłaty najwyżej jedna otwarta korekta, także przy równoczesnych zapisach.

describe.skipIf(!DB_URL)('opłata od biur: jedna otwarta korekta naraz', () => {
  let db: pg.Pool
  let office: string
  beforeAll(async () => {
    db = pool(10)
    office = (await seedCompany(db, 'Biuro test')).companyId
  })
  afterAll(() => db?.end())

  const add = async (status: string, corrects: string | null) => {
    const source = randomUUID()
    await db.query('insert into sales_invoices (id, company_id) values ($1, $2)', [source, office])
    const { rows } = await db.query<{ id: string }>(
      `insert into office_commissions (office_company_id, source_invoice_id, base_net, pct, amount, status, corrects_commission_id, planned_invoice_id)
       values ($1, $2, 1000, 11, 110, $3, $4, gen_random_uuid()) returning id`,
      [office, source, status, corrects],
    )
    return rows[0].id
  }

  it('z ośmiu równoczesnych korekt otwiera się jedna; następna dopiero po zamknięciu poprzedniej', async () => {
    const root = await add('issued', null)
    const res = await Promise.allSettled(Array.from({ length: 8 }, () => add('pending', root)))
    const ok = res.filter(r => r.status === 'fulfilled')
    expect(ok).toHaveLength(1)
    for (const r of res)
      if (r.status === 'rejected') expect(String(r.reason)).toContain('office_commissions_open_correction_uq')
    await expect(add('draft', root)).rejects.toThrow(/open_correction_uq/)
    await db.query(`update office_commissions set status = 'issued' where id = $1`, [ok[0].value])
    await add('pending', root)
  })

  it('opłaty za różne faktury pierwotne nie blokują się nawzajem', async () => {
    await add('pending', null)
    await add('pending', null)
    const a = await add('issued', null)
    const b = await add('issued', null)
    await add('pending', a)
    await add('pending', b)
  })
})
