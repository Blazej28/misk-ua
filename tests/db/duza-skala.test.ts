import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 539: szybsze wersje funkcji mają dawać dokładnie te same wyniki co poprzednie.

describe.skipIf(!DB_URL)('funkcje pod dużą skalę (539)', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  /** Zapis z nagłówkami aplikacji (dziennik działań), w jednej transakcji. */
  async function asUser(user: string, op: string, sql: string, params: unknown[], extra: Record<string, string> = {}) {
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query(`select set_config('request.headers', $1, true)`, [
        JSON.stringify({ 'x-misk-user': user, 'x-misk-op': op, ...extra }),
      ])
      const r = await c.query(sql, params)
      await c.query('commit')
      return r
    } catch (e) {
      await c.query('rollback')
      throw e
    } finally {
      c.release()
    }
  }

  it('obrót roczny: faktura z MiSK pobrana też z KSeF liczy się raz, szkic i inny rok nie chowają kopii', async () => {
    const { companyId } = await seedCompany(db)
    const other = await seedCompany(db)
    const own = (ksef: string, status: string, date: string, company = companyId) =>
      db.query(
        `insert into sales_invoices (company_id, status, issue_date, net_total, gross_total, buyer_nip, ksef_number)
         values ($1, $2, $3, 100, 123, '5555555555', $4)`,
        [company, status, date, ksef],
      )
    const imported = (ksef: string) =>
      db.query(
        `insert into ksef_imported_invoices (company_id, ksef_number, invoice_number, subject_type, issue_date, net_amount, gross_amount, buyer_nip)
         values ($1, $2, $2, 'Subject1', '2026-05-10', 100, 123, '5555555555')`,
        [companyId, ksef],
      )
    const n = Array.from({ length: 5 }, () => `K-${randomUUID()}`)
    await own(n[0], 'issued', '2026-05-10') // kopia pominięta
    await own(n[1], 'draft', '2026-05-10') // szkic się nie liczy, kopia tak
    await own(n[2], 'issued', '2025-12-31') // poza okresem, kopia się liczy
    await own(n[3], 'issued', '2026-05-10', other.companyId) // cudza firma nie chowa kopii
    for (const k of n) await imported(k)
    const { rows } = await db.query(`select * from office_year_revenue($1, '2026-01-01', '2026-12-31')`, [[companyId]])
    expect(rows).toHaveLength(1)
    expect(Number(rows[0].sales_net)).toBe(500)
    expect(Number(rows[0].sales_gross)).toBe(615)
  })

  it('salda rachunków: suma, suma po saldzie otwarcia, liczba i ostatnia data', async () => {
    const { companyId } = await seedCompany(db)
    const acc = randomUUID()
    await db.query(
      `insert into company_bank_accounts (id, company_id, account_number, opening_balance_date) values ($1, $2, $3, '2026-02-01')`,
      [acc, companyId, `PL${Date.now()}`],
    )
    for (const [day, amount] of [
      ['2026-01-31', 10],
      ['2026-02-01', 20],
      ['2026-02-02', 40.5],
      ['2026-02-02', -0.25],
    ])
      await db.query(
        `insert into bank_transactions (company_id, bank_account_id, booking_date, amount, dedupe_key) values ($1, $2, $3, $4, $5)`,
        [companyId, acc, day, amount, randomUUID()],
      )
    const { rows } = await db.query(
      'select bank_account_id, total, after_opening, tx_count, last_date::text from misk_bank_account_sums($1)',
      [companyId],
    )
    expect(rows).toEqual([
      { bank_account_id: acc, total: '70.25', after_opening: '40.25', tx_count: '4', last_date: '2026-02-02' },
    ])
  })

  it('dziennik zna firmę pozycji faktury, a „Cofnij” i „Przywróć” trafiają w rekord po kluczu (uuid i text)', async () => {
    const { companyId, userId } = await seedCompany(db)
    const inv = randomUUID()
    await db.query(`insert into sales_invoices (id, company_id, status) values ($1, $2, 'draft')`, [inv, companyId])
    const op = randomUUID()
    await asUser(userId, op, `insert into sales_invoice_items (invoice_id, name) values ($1, 'Towar')`, [inv])
    const log = await db.query('select company_id, table_name from company_activity_log where op_id = $1', [op])
    expect(log.rows).toEqual([{ company_id: companyId, table_name: 'sales_invoice_items' }])
    const undo = await db.query('select misk_undo_ops($1, $2, $3) as n', [[op], userId, companyId])
    expect(undo.rows[0].n).toBe(1)
    const items = await db.query('select 1 from sales_invoice_items where invoice_id = $1', [inv])
    expect(items.rowCount).toBe(0)

    const op2 = randomUUID()
    await asUser(userId, op2, `update companies set city = 'Gdynia' where id = $1`, [companyId])
    const restored = await db.query('select misk_restore_ops($1, $2, $3) as n', [[op2], userId, companyId])
    expect(restored.rows[0].n).toBe(1)
    const co = await db.query('select city from companies where id = $1', [companyId])
    expect(co.rows[0].city).toBeNull()
  })

  it('kontrola „ktoś zmienił to w międzyczasie” nadal zatrzymuje zapis', async () => {
    const { companyId, userId } = await seedCompany(db)
    const inv = randomUUID()
    await db.query(`insert into sales_invoices (id, company_id, status) values ($1, $2, 'draft')`, [inv, companyId])
    const since = new Date(Date.now() - 60_000).toISOString()
    const upd = 'update sales_invoices set notes = $2 where id = $1'
    await asUser('ktos-inny', randomUUID(), upd, [inv, 'a'])
    const edit = { 'x-misk-edit': `sales_invoices:${inv}`, 'x-misk-since': since }
    await expect(asUser(userId, randomUUID(), upd, [inv, 'b'], edit)).rejects.toThrow(/MISK_CONFLICT/)
    await asUser('ktos-inny', randomUUID(), upd, [inv, 'c'], edit) // własna wcześniejsza zmiana nie blokuje
  })
})
