import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany, uid } from './helpers'

/**
 * Strażnicy w bazie – testy zachowania dopisane po teście mutacyjnym.
 * Mutacje kopii funkcji wyzwalaczy na bazie testowej (usunięcie pojedynczego warunku, wyłączenie wyzwalacza,
 * usunięcie unikalnego indeksu) przechodziły przez dotychczasowe testy, bo te zmieniały kilka kolumn naraz
 * albo nie dotykały danej ścieżki (zaksięgowany dowód, zamknięty miesiąc, otwarcie bez powodu, historia ksiąg…).
 * Każda kolumna i każdy strażnik sprawdzany osobno. Dane syntetyczne.
 */

describe.skipIf(!DB_URL)('strażnicy w bazie (testy mutacyjne)', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(4)
  })
  afterAll(() => db?.end())

  /** Dowód (szkic) z zapisami Wn/Ma; posted=true – zaksięgowany. */
  const entry = async (companyId: string, opts: { posted?: boolean; date?: string; sourceKey?: string } = {}) => {
    const date = opts.date ?? '2026-10-10'
    const { rows } = await db.query<{ id: string }>(
      `insert into gl_entries (company_id, year, journal, doc_number, doc_date, booking_date, description, source_key)
       values ($1, 2026, 'PK', $2, $3, $3, 'test', $4) returning id`,
      [companyId, uid('PK'), date, opts.sourceKey ?? null],
    )
    const id = rows[0].id
    await db.query(
      `insert into gl_lines (company_id, entry_id, account_number, side, amount)
       values ($1, $2, '130', 'Wn', 100), ($1, $2, '201', 'Ma', 100)`,
      [companyId, id],
    )
    if (opts.posted)
      await db.query("update gl_entries set status = 'posted', entry_no = $2 where id = $1", [
        id,
        Math.floor(Math.random() * 1e6),
      ])
    return id
  }

  it('zaksięgowanego dowodu nie można usunąć ani zmienić; jego zapisów też nie (szkic – można)', async () => {
    const { companyId } = await seedCompany(db)
    const posted = await entry(companyId, { posted: true })
    await expect(db.query('delete from gl_entries where id = $1', [posted])).rejects.toThrow(/nie można usunąć/)
    await expect(db.query("update gl_entries set description = 'x' where id = $1", [posted])).rejects.toThrow(
      /nie można zmienić/,
    )
    await expect(db.query('update gl_lines set amount = 1 where entry_id = $1', [posted])).rejects.toThrow(
      /nie można zmienić/,
    )
    await expect(db.query('delete from gl_lines where entry_id = $1', [posted])).rejects.toThrow(/nie można zmienić/)
    const draft = await entry(companyId)
    expect((await db.query("update gl_entries set description = 'y' where id = $1", [draft])).rowCount).toBe(1)
    expect((await db.query('update gl_lines set amount = 50 where entry_id = $1', [draft])).rowCount).toBe(2)
  })

  it('zapis do zamkniętego miesiąca jest zablokowany, do otwartego – dozwolony', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into gl_periods (company_id, period, status) values ($1, '2026-09', 'closed'), ($1, '2026-08', 'open')",
      [companyId],
    )
    await expect(entry(companyId, { date: '2026-09-15' })).rejects.toThrow(/Miesiąc 2026-09 jest zamknięty/)
    await expect(entry(companyId, { date: '2026-08-15' })).resolves.toBeTruthy()
  })

  it('ponowne otwarcie miesiąca i roku wymaga powodu (min. 5 znaków)', async () => {
    const { companyId } = await seedCompany(db)
    await db.query("insert into gl_periods (company_id, period, status) values ($1, '2026-07', 'closed')", [companyId])
    await db.query(
      "insert into gl_fiscal_years (company_id, year, start_date, end_date, status) values ($1, 2025, '2025-01-01', '2025-12-31', 'closed')",
      [companyId],
    )
    await expect(
      db.query("update gl_periods set status = 'open' where company_id = $1 and period = '2026-07'", [companyId]),
    ).rejects.toThrow(/powód/)
    await expect(
      db.query("update gl_fiscal_years set status = 'open', reopen_reason = 'abc' where company_id = $1", [companyId]),
    ).rejects.toThrow(/powód/)
    expect(
      (
        await db.query(
          "update gl_periods set status = 'open', reopen_reason = 'korekta faktury' where company_id = $1 and period = '2026-07'",
          [companyId],
        )
      ).rowCount,
    ).toBe(1)
    expect(
      (
        await db.query(
          "update gl_fiscal_years set status = 'open', reopen_reason = 'korekta CIT' where company_id = $1",
          [companyId],
        )
      ).rowCount,
    ).toBe(1)
  })

  it('historii zmian ksiąg (gl_audit_log) nie można zmienić ani usunąć', async () => {
    const { rows } = await db.query<{ id: string }>(
      "insert into gl_audit_log (table_name, op, actor) values ('gl_entries', 'UPDATE', 'u-test') returning id",
    )
    await expect(db.query("update gl_audit_log set actor = 'ktos' where id = $1", [rows[0].id])).rejects.toThrow(
      /nie można/,
    )
    await expect(db.query('delete from gl_audit_log where id = $1', [rows[0].id])).rejects.toThrow(/nie można/)
  })

  it('wpis historii działań: każda kolumna treści osobno jest chroniona', async () => {
    const { companyId } = await seedCompany(db)
    const other = await seedCompany(db, 'Inna')
    const { rows } = await db.query<{ id: string }>(
      `insert into company_activity_log (company_id, actor, op_id, table_name, row_key, parent_key, action, record_label, page,
         old_data, new_data, undoable, undo_block)
       values ($1, 'u-1', 'op-' || gen_random_uuid(), 'sales_invoices', 'r1', 'p1', 'UPDATE', 'Faktura', '/x',
         '{"a":1}', '{"a":2}', true, null) returning id`,
      [companyId],
    )
    const changes: [string, string][] = [
      ['company_id', `'${other.companyId}'`],
      ['actor', "'u-2'"],
      ['op_id', "'op-inne'"],
      ['table_name', "'documents'"],
      ['row_key', "'r2'"],
      ['parent_key', "'p2'"],
      ['action', "'DELETE'"],
      ['record_label', "'Inna'"],
      ['page', "'/y'"],
      ['old_data', `'{"a":9}'`],
      ['new_data', `'{"a":9}'`],
      ['undoable', 'false'],
      ['undo_block', "'blok'"],
      ['created_at', "now() - interval '1 day'"],
    ]
    for (const [col, val] of changes) {
      await expect(
        db.query(`update company_activity_log set ${col} = ${val} where id = $1`, [rows[0].id]),
        col,
      ).rejects.toThrow(/nie można zmieniać/)
    }
  })

  describe('wystawiona faktura: każda chroniona kolumna osobno', () => {
    const invoice = async (companyId: string, extra: Record<string, unknown> = {}) => {
      const cols = { status: 'issued', kind: 'VAT', number: uid('N'), ksef_status: 'not_sent', ...extra }
      const keys = Object.keys(cols)
      const { rows } = await db.query<{ id: string }>(
        `insert into sales_invoices (company_id, net_total, vat_total, gross_total, issue_date, sale_date, buyer_name, buyer_nip,
           ${keys.join(', ')})
         values ($1, 100, 23, 123, '2026-12-01', '2026-12-01', 'Nabywca', '5260250274',
           ${keys.map((_, i) => `$${i + 2}`).join(', ')}) returning id`,
        [companyId, ...Object.values(cols)],
      )
      return rows[0].id
    }

    it('zmiana numeru, dat, kwot, nabywcy, firmy albo faktury korygowanej – zablokowana', async () => {
      const { companyId } = await seedCompany(db)
      const other = await seedCompany(db, 'Inna')
      const id = await invoice(companyId)
      const ref = await invoice(companyId)
      const changes: [string, string][] = [
        ['company_id', `'${other.companyId}'`],
        ['kind', "'UPR'"],
        ['number', "'X/1/2026'"],
        ['issue_date', "'2026-11-30'"],
        ['sale_date', "'2026-11-30'"],
        ['exchange_rate', '4.25'],
        ['net_total', '1'],
        ['vat_total', '1'],
        ['gross_total', '1'],
        ['vat_total_pln', '1'],
        ['vat_breakdown', `'[{"rate":"8"}]'`],
        ['buyer_nip', "'1111111111'"],
        ['buyer_tax_id', "'DE123456789'"],
        ['buyer_name', "'Ktoś inny'"],
        ['corrected_invoice_id', `'${ref}'`],
      ]
      for (const [col, val] of changes) {
        await expect(db.query(`update sales_invoices set ${col} = ${val} where id = $1`, [id]), col).rejects.toThrow(
          /nie można zmienić/,
        )
      }
      // waluta bez kursu: zatrzyma ją któryś ze strażników
      await expect(db.query("update sales_invoices set currency = 'EUR' where id = $1", [id])).rejects.toThrow()
    })

    it('faktura przyjęta w KSeF jest zablokowana także wtedy, gdy czeka na akceptację', async () => {
      const { companyId } = await seedCompany(db)
      const id = await invoice(companyId, { ksef_status: 'accepted', approval_status: 'pending' })
      await expect(db.query('update sales_invoices set gross_total = 1 where id = $1', [id])).rejects.toThrow(
        /nie można zmienić/,
      )
      // dla porównania: w akceptacji przed KSeF – poprawka dozwolona
      const pending = await invoice(companyId, { approval_status: 'pending' })
      expect(
        (
          await db.query('update sales_invoices set gross_total = 1, net_total = 1, vat_total = 0 where id = $1', [
            pending,
          ])
        ).rowCount,
      ).toBe(1)
    })
  })

  describe('unikalne klucze idempotencji', () => {
    it('ta sama operacja bankowa (company_id + dedupe_key) zapisze się raz; w innej firmie – osobno', async () => {
      const { companyId } = await seedCompany(db)
      const other = await seedCompany(db, 'Inna')
      const tx = (c: string) =>
        db.query(
          "insert into bank_transactions (company_id, booking_date, amount, currency, dedupe_key) values ($1, '2026-12-01', 10, 'PLN', 'v2|k|1')",
          [c],
        )
      await tx(companyId)
      await expect(tx(companyId)).rejects.toThrow(/duplicate key|unique/i)
      await expect(tx(other.companyId)).resolves.toBeTruthy()
    })

    it('webhook WhatsApp: drugie zajęcie tej samej wiadomości nic nie zwraca (ON CONFLICT DO NOTHING)', async () => {
      const m = uid('wamid')
      const claim = () =>
        db.query(
          'insert into whatsapp_webhook_claims (message_id) values ($1) on conflict (message_id) do nothing returning message_id',
          [m],
        )
      expect((await claim()).rowCount).toBe(1)
      expect((await claim()).rowCount).toBe(0)
    })

    it('księga opłat komunikacji: ten sam klucz idempotencji tylko raz', async () => {
      const { companyId } = await seedCompany(db)
      const key = uid('idem')
      const add = () =>
        db.query(
          "insert into comm_ledger (company_id, kind, amount, currency, idempotency_key) values ($1, 'topup', 10, 'PLN', $2)",
          [companyId, key],
        )
      await add()
      await expect(add()).rejects.toThrow(/duplicate key|unique/i)
    })

    it('wiadomość przychodząca od klienta (ten sam SID dostawcy) zapisze się raz', async () => {
      const { companyId } = await seedCompany(db)
      const sid = 'SM' + 'a'.repeat(32)
      const add = () =>
        db.query(
          "insert into customer_messages (company_id, direction, channel, status, provider_message_id) values ($1, 'in', 'sms', 'received', $2)",
          [companyId, sid],
        )
      await add()
      await expect(add()).rejects.toThrow(/duplicate key|unique/i)
    })
  })

  it('cofnięcie zmiany środka trwałego po zaksięgowanej amortyzacji jest zablokowane', async () => {
    const { companyId } = await seedCompany(db)
    const { rows } = await db.query<{ id: string }>(
      "insert into fixed_assets (company_id, name, commissioning_date, initial_value) values ($1, 'Laptop', '2026-01-10', 5000) returning id",
      [companyId],
    )
    await entry(companyId, { posted: true, date: '2026-02-28', sourceKey: uid('dep:') })
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query("set local app.undo_skip = 'on'")
      await expect(c.query("update fixed_assets set name = 'Laptop 2' where id = $1", [rows[0].id])).rejects.toThrow(
        /nie da się cofnąć/,
      )
      await c.query('rollback')
    } finally {
      c.release()
    }
    // zwykła zmiana (nie „Cofnij”) działa
    expect((await db.query("update fixed_assets set name = 'Laptop 3' where id = $1", [rows[0].id])).rowCount).toBe(1)
  })
})
