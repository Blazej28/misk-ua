import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 490 (PRODUCT OMEGA 360, 3D): wersje cennika zapisuje baza, a zapisanej kalkulacji nikt nie zmieni.

describe.skipIf(!DB_URL)('specyfikacja faktury biura', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(10)
  })
  afterAll(() => db?.end())

  const items = (price: number) => JSON.stringify([{ name: 'Usługi', quantity: 1, unit_price: price, vat_rate: '23' }])
  const schedule = async () => {
    const { companyId } = await seedCompany(db)
    const client = await seedCompany(db, 'Klient test')
    const { rows } = await db.query<{ id: string }>(
      `insert into recurring_invoices (company_id, buyer_company_id, name, next_run, service_items)
       values ($1, $2, 'Usługi', '2026-12-01', $3) returning id`,
      [companyId, client.companyId, items(500)],
    )
    return { companyId, clientId: client.companyId, id: rows[0].id }
  }
  const versions = async (id: string) =>
    (
      await db.query<{ version: number; price_mode: string; price: string }>(
        `select version, price_mode, items->0->>'unit_price' as price from office_price_versions
         where recurring_id = $1 order by version`,
        [id],
      )
    ).rows
  const spec = async (s: Awaited<ReturnType<typeof schedule>>) => {
    const inv = await db.query<{ id: string }>(
      "insert into sales_invoices (company_id, status, recurring_id, recurring_run_date) values ($1, 'draft', $2, '2026-12-01') returning id",
      [s.companyId, s.id],
    )
    const { rows } = await db.query<{ id: string }>(
      `insert into office_invoice_specs (recurring_id, run_date, company_id, client_id, months, invoice_id, hash, net, vat, gross, snapshot)
       values ($1, '2026-12-01', $2, $3, '{2026-11}', $4, 'h', 990, 227.70, 1217.70, '{}') returning id`,
      [s.id, s.companyId, s.clientId, inv.rows[0].id],
    )
    return { id: rows[0].id, invoiceId: inv.rows[0].id }
  }

  it('zmiana cen albo trybu NETTO/BRUTTO daje nową wersję, inne ustawienia nie', async () => {
    const s = await schedule()
    await db.query(
      "update recurring_invoices set next_run = '2027-01-01', service_items = service_items where id = $1",
      [s.id],
    )
    await db.query('update recurring_invoices set service_items = $2 where id = $1', [s.id, items(600)])
    await db.query("update recurring_invoices set service_price_mode = 'gross' where id = $1", [s.id])
    expect(await versions(s.id)).toEqual([
      { version: 1, price_mode: 'net', price: '500' },
      { version: 2, price_mode: 'net', price: '600' },
      { version: 3, price_mode: 'gross', price: '600' },
    ])
  })

  it('równoległe zmiany cennika dostają kolejne numery', async () => {
    const s = await schedule()
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        db.query('update recurring_invoices set service_items = $2 where id = $1', [s.id, items(i + 1)]),
      ),
    )
    expect((await versions(s.id)).map(v => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('zwykła faktura cykliczna bez cennika biura nie tworzy wersji', async () => {
    const { companyId } = await seedCompany(db)
    const { rows } = await db.query<{ id: string }>(
      "insert into recurring_invoices (company_id, name, next_run) values ($1, 'Najem', '2026-12-01') returning id",
      [companyId],
    )
    expect(await versions(rows[0].id)).toEqual([])
  })

  it('zapisanej specyfikacji i wersji cennika nie da się zmienić ani przepiąć na inną fakturę', async () => {
    const s = await schedule()
    const a = await spec(s)
    const b = await db.query<{ id: string }>(
      "insert into sales_invoices (company_id, status) values ($1, 'draft') returning id",
      [s.companyId],
    )
    const fail = { code: '23514' }
    await expect(db.query('update office_invoice_specs set net = 1 where id = $1', [a.id])).rejects.toMatchObject(fail)
    await expect(
      db.query('update office_invoice_specs set invoice_id = $2 where id = $1', [a.id, b.rows[0].id]),
    ).rejects.toMatchObject(fail)
    await expect(
      db.query("update office_price_versions set items = '[]' where recurring_id = $1", [s.id]),
    ).rejects.toMatchObject(fail)
  })

  it('usunięcie szkicu i harmonogramu zostawia historię', async () => {
    const s = await schedule()
    const a = await spec(s)
    await db.query('delete from sales_invoices where id = $1', [a.invoiceId])
    await db.query('delete from recurring_invoices where id = $1', [s.id])
    const { rows } = await db.query('select recurring_id, invoice_id, gross from office_invoice_specs where id = $1', [
      a.id,
    ])
    expect(rows).toEqual([{ recurring_id: null, invoice_id: null, gross: '1217.70' }])
    const left = await db.query('select version from office_price_versions where company_id = $1', [s.companyId])
    expect(left.rows).toEqual([{ version: 1 }])
  })

  it('druga faktura za to samo zobowiązanie i okres jest odrzucana, po anulowaniu – dozwolona', async () => {
    const s = await schedule()
    const a = await spec(s)
    await expect(spec(s)).rejects.toMatchObject({ code: '23505' })
    await db.query("update sales_invoices set status = 'cancelled' where id = $1", [a.invoiceId])
    await expect(spec(s)).resolves.toBeTruthy()
  })

  it('zalogowany użytkownik nie czyta tabel wprost', async () => {
    for (const t of ['office_price_versions', 'office_invoice_specs']) {
      const { rows } = await db.query(
        "select has_table_privilege('authenticated', $1, 'select') as a, has_table_privilege('anon', $1, 'select') as b",
        [`public.${t}`],
      )
      expect(rows[0]).toEqual({ a: false, b: false })
    }
  })
})
