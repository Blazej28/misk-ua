import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// D7 (migracja 373). Dane syntetyczne.

describe.skipIf(!DB_URL)('strażnicy finansowi w bazie', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(12)
  })
  afterAll(() => db?.end())

  const entry = async (companyId: string, lines: [string, 'Wn' | 'Ma', number][]) => {
    const { rows } = await db.query<{ id: string }>(
      "insert into gl_entries (company_id, year, journal, doc_number, doc_date, booking_date, description) values ($1, 2026, 'PK', 'PK/1', '2026-10-10', '2026-10-10', 'test') returning id",
      [companyId],
    )
    for (const [acc, side, amount] of lines)
      await db.query(
        'insert into gl_lines (company_id, entry_id, account_number, side, amount) values ($1, $2, $3, $4, $5)',
        [companyId, rows[0].id, acc, side, amount],
      )
    return rows[0].id
  }
  const post = (id: string, no: number) =>
    db.query("update gl_entries set status = 'posted', entry_no = $2 where id = $1", [id, no])

  it('niezbilansowanego dowodu i dowodu bez zapisów nie da się zaksięgować; zbilansowany – tak', async () => {
    const { companyId } = await seedCompany(db)
    await expect(
      post(
        await entry(companyId, [
          ['130', 'Wn', 100],
          ['201', 'Ma', 50],
        ]),
        1,
      ),
    ).rejects.toThrow(/nie bilansuje/)
    await expect(post(await entry(companyId, []), 2)).rejects.toThrow(/bez zapisów/)
    await expect(
      db.query(
        "insert into gl_entries (company_id, year, journal, doc_number, doc_date, booking_date, description, status, entry_no) values ($1, 2026, 'PK', 'x', '2026-10-10', '2026-10-10', 'x', 'posted', 3)",
        [companyId],
      ),
    ).rejects.toThrow(/bez zapisów/)
    const ok = await post(
      await entry(companyId, [
        ['130', 'Wn', 100],
        ['201', 'Ma', 100],
      ]),
      4,
    )
    expect(ok.rowCount).toBe(1)
    // storno czerwone (kwoty ujemne) też się bilansuje
    const red = await post(
      await entry(companyId, [
        ['130', 'Wn', -100],
        ['201', 'Ma', -100],
      ]),
      5,
    )
    expect(red.rowCount).toBe(1)
  })

  it('ta sama operacja bankowa dwa razy (równolegle) na tę samą fakturę → jedna wpłata', async () => {
    const { companyId } = await seedCompany(db)
    const inv = await db.query<{ id: string }>(
      "insert into sales_invoices (company_id, status, kind, number, net_total, vat_total, gross_total) values ($1, 'issued', 'VAT', 'B1/12/2026', 100, 23, 123) returning id",
      [companyId],
    )
    const tx = await db.query<{ id: string }>(
      "insert into bank_transactions (company_id, booking_date, amount, currency, dedupe_key) values ($1, '2026-12-01', 246, 'PLN', $2) returning id",
      [companyId, `b1-${companyId}`],
    )
    const ins = (invoiceId: string) =>
      db.query(
        "insert into sales_invoice_payments (company_id, invoice_id, amount, payment_date, source, bank_transaction_id) values ($1, $2, 123, '2026-12-01', 'bank_file', $3)",
        [companyId, invoiceId, tx.rows[0].id],
      )
    const res = await Promise.allSettled([ins(inv.rows[0].id), ins(inv.rows[0].id), ins(inv.rows[0].id)])
    expect(res.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    // ta sama operacja na inną fakturę (jeden przelew za dwie faktury) – dozwolone
    const inv2 = await db.query<{ id: string }>(
      "insert into sales_invoices (company_id, status, kind, number, net_total, vat_total, gross_total) values ($1, 'issued', 'VAT', 'B2/12/2026', 100, 23, 123) returning id",
      [companyId],
    )
    expect((await ins(inv2.rows[0].id)).rowCount).toBe(1)
  })

  it('misk_replace_payroll_entries odrzuca wypłaconą listę, szkic przelicza', async () => {
    const { companyId } = await seedCompany(db)
    const emp = await db.query<{ id: string }>(
      "insert into employees (company_id, first_name, last_name) values ($1, 'Jan', 'Syntetyczny') returning id",
      [companyId],
    )
    const list = (status: string) =>
      db.query<{ id: string }>(
        "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end, status) values ($1, 'Lista', '2026-11-01', '2026-11-30', $2) returning id",
        [companyId, status],
      )
    const rows = JSON.stringify([{ company_id: companyId, employee_id: emp.rows[0].id }])
    const paid = await list('paid')
    await expect(
      db.query('select misk_replace_payroll_entries($1, $2::jsonb) as n', [paid.rows[0].id, rows]),
    ).rejects.toThrow(/zatwierdzona albo wypłacona/)
    const draft = await list('draft')
    const r = await db.query('select misk_replace_payroll_entries($1, $2::jsonb) as n', [draft.rows[0].id, rows])
    expect(r.rows[0].n).toBe(1)
  })

  it('5 równoległych pobrań z pakietu 5 wiadomości → wszystkie z pakietu', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into comm_company_packages (company_id, name, channel, quantity, used, currency, status) values ($1, 'Pakiet 5', 'sms', 5, 0, 'PLN', 'active')",
      [companyId],
    )
    const runs = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        db.query<{ p: string | null }>("select comm_package_take($1, 'sms', 'utility', 1, $2, null) as p", [
          companyId,
          `pkg:${companyId}:${i}`,
        ]),
      ),
    )
    expect(runs.filter(r => r.rows[0].p)).toHaveLength(5)
    const { rows } = await db.query('select used, status from comm_company_packages where company_id = $1', [companyId])
    expect(rows[0]).toMatchObject({ used: 5, status: 'used' })
  })

  it('drugi zwrot tego samego pobrania innym kluczem nic nie zwraca', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into comm_company_packages (company_id, name, channel, quantity, used, currency, status) values ($1, 'Pakiet 5', 'sms', 5, 0, 'PLN', 'active')",
      [companyId],
    )
    await db.query("select comm_package_take($1, 'sms', 'utility', 1, $2, null)", [companyId, `t1:${companyId}`])
    await db.query("select comm_package_take($1, 'sms', 'utility', 1, $2, null)", [companyId, `t2:${companyId}`])
    const a = await db.query('select comm_package_return($1, $2) as ok', [`t1:${companyId}`, `r1a:${companyId}`])
    const b = await db.query('select comm_package_return($1, $2) as ok', [`t1:${companyId}`, `r1b:${companyId}`])
    expect([a.rows[0].ok, b.rows[0].ok]).toEqual([true, false])
    const { rows } = await db.query('select used from comm_company_packages where company_id = $1', [companyId])
    expect(Number(rows[0].used)).toBe(1)
  })
})
