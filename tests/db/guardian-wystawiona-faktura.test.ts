import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// wystawionej faktury nie można zmienić ani usunąć w bazie – tylko korekta
// albo anulowanie (migracja 372). Wyjątki: odrzucona w KSeF / błąd wysyłki, w akceptacji, ze zdjęcia.

describe.skipIf(!DB_URL)('wystawiona faktura sprzedaży', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const invoice = async (companyId: string, extra: Record<string, unknown> = {}) => {
    const cols = { status: 'issued', kind: 'VAT', number: 'N8/12/2026', ksef_status: 'not_sent', ...extra }
    const keys = Object.keys(cols)
    const { rows } = await db.query<{ id: string }>(
      `insert into sales_invoices (company_id, net_total, vat_total, gross_total, ${keys.join(', ')})
       values ($1, 100, 23, 123, ${keys.map((_, i) => `$${i + 2}`).join(', ')}) returning id`,
      [companyId, ...Object.values(cols)],
    )
    // pozycja wstawiana przed wystawieniem (jak w aplikacji): przy wystawionej fakturze idzie przez tryb replica
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query("set local session_replication_role = 'replica'")
      await c.query(
        "insert into sales_invoice_items (invoice_id, position, name, quantity, unit_price, vat_rate, net, vat, gross) values ($1, 1, 'Usługa', 1, 100, '23', 100, 23, 123)",
        [rows[0].id],
      )
      await c.query('commit')
    } finally {
      c.release()
    }
    return rows[0].id
  }
  const items = (id: string) =>
    db.query('select misk_replace_invoice_items($1, $2::jsonb)', [
      id,
      JSON.stringify([
        { position: 1, name: 'Inna', quantity: 1, unit_price: 1, vat_rate: '23', net: 1, vat: 0.23, gross: 1.23 },
      ]),
    ])
  const removeInvoice = (id: string) => db.query('DELETE FROM sales_invoices WHERE id = $1', [id])
  const removeItems = (id: string) => db.query('DELETE FROM sales_invoice_items WHERE invoice_id = $1', [id])

  it('wystawiona (poza KSeF): zmiana kwot, numeru i pozycji oraz usunięcie są zablokowane', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId)
    await expect(
      db.query("update sales_invoices set net_total = 1, gross_total = 1.23, number = 'X/1' where id = $1", [id]),
    ).rejects.toThrow(/nie można zmienić/)
    await expect(db.query("update sales_invoices set status = 'draft' where id = $1", [id])).rejects.toThrow(
      /nie można zmienić/,
    )
    await expect(items(id)).rejects.toThrow(/nie można zmienić/)
    await expect(removeItems(id)).rejects.toThrow(/nie można zmienić/)
    await expect(removeInvoice(id)).rejects.toThrow(/nie można usunąć/)
  })

  it('wystawiona: status KSeF, numer KSeF, XML, płatność i anulowanie działają jak dotąd', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId)
    for (const sql of [
      "update sales_invoices set ksef_status = 'queued' where id = $1",
      "update sales_invoices set ksef_status = 'processing', xml_content = '<Faktura/>', xml_hash = 'h' where id = $1",
      "update sales_invoices set ksef_status = 'accepted', ksef_number = 'KS-' || $1::text, ksef_error = null where id = $1",
      "update sales_invoices set payment_status = 'paid', paid_amount = 123, paid_at = now() where id = $1",
    ])
      expect((await db.query(sql, [id])).rowCount).toBe(1)
    const other = await invoice(companyId, { number: 'N8/13/2026' })
    expect((await db.query("update sales_invoices set status = 'cancelled' where id = $1", [other])).rowCount).toBe(1)
  })

  it('odrzucona w KSeF albo w akceptacji: poprawka i pozycje dozwolone (ponowna wysyłka)', async () => {
    const { companyId } = await seedCompany(db)
    const rejected = await invoice(companyId, { ksef_status: 'rejected' })
    await items(rejected)
    expect(
      (await db.query("update sales_invoices set net_total = 1, ksef_status = 'not_sent' where id = $1", [rejected]))
        .rowCount,
    ).toBe(1)
    const pending = await invoice(companyId, { number: 'N8/14/2026', approval_status: 'pending' })
    await items(pending)
    expect((await db.query('update sales_invoices set net_total = 2 where id = $1', [pending])).rowCount).toBe(1)
  })

  it('faktury z wpłatą nie da się usunąć (wpłaty nie znikają kaskadą)', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId, { ksef_status: 'rejected' })
    await db.query(
      "insert into sales_invoice_payments (company_id, invoice_id, amount, payment_date) values ($1, $2, 123, '2026-11-20')",
      [companyId, id],
    )
    await expect(removeInvoice(id)).rejects.toThrow(/wpłaty/)
  })

  it('szkic: zmiana, pozycje i usunięcie bez zmian; usunięcie firmy kasuje jej wystawione faktury', async () => {
    const { companyId } = await seedCompany(db)
    const draft = await invoice(companyId, { status: 'draft', number: null })
    await items(draft)
    expect((await db.query('update sales_invoices set net_total = 5 where id = $1', [draft])).rowCount).toBe(1)
    expect((await removeInvoice(draft)).rowCount).toBe(1)
    await invoice(companyId)
    await db.query('DELETE FROM company_users WHERE company_id = $1', [companyId])
    await db.query('DELETE FROM companies WHERE id = $1', [companyId])
    const { rows } = await db.query('select count(*)::int as n from sales_invoices where company_id = $1', [companyId])
    expect(rows[0].n).toBe(0)
  })
})
