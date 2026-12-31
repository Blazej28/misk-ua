import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// (test, obejście): wystawiona faktura wysłana nabywcy e-mailem nie otwiera się
// do zmian przez wysłanie do akceptacji (approval_status pending / rejected) – migracja 396.

describe.skipIf(!DB_URL)('akceptacja nie otwiera faktury wysłanej e-mailem', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const invoice = async (companyId: string, extra: Record<string, unknown> = {}) => {
    const cols = { status: 'issued', kind: 'VAT', number: `A/${Math.random()}`, ksef_status: 'not_sent', ...extra }
    const keys = Object.keys(cols)
    const { rows } = await db.query<{ id: string }>(
      `insert into sales_invoices (company_id, net_total, vat_total, gross_total, buyer_name, ${keys.join(', ')})
       values ($1, 100, 23, 123, 'Nabywca A', ${keys.map((_, i) => `$${i + 2}`).join(', ')}) returning id`,
      [companyId, ...Object.values(cols)],
    )
    return rows[0].id
  }

  it('wysłana e-mailem, potem „do akceptacji”: zmiana kwot i nabywcy oraz usunięcie zablokowane', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId, { last_emailed_at: '2026-12-10T10:00:00Z' })
    // samo przejście do akceptacji (status akceptacji) jest dozwolone – blokowana jest zmiana treści
    expect(
      (await db.query("update sales_invoices set approval_status = 'pending', approval_step = 0 where id = $1", [id]))
        .rowCount,
    ).toBe(1)
    await expect(
      db.query("update sales_invoices set net_total = 1, gross_total = 1.23, buyer_name = 'Inny' where id = $1", [id]),
    ).rejects.toThrow(/nie można zmienić/)
    await db.query("update sales_invoices set approval_status = 'rejected' where id = $1", [id])
    await expect(db.query('delete from sales_invoices where id = $1', [id])).rejects.toThrow(/nie można usunąć/)
  })

  it('niewysłana faktura w akceptacji: poprawka dozwolona jak dotąd', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId, { approval_status: 'pending' })
    expect((await db.query('update sales_invoices set net_total = 2 where id = $1', [id])).rowCount).toBe(1)
  })
})
