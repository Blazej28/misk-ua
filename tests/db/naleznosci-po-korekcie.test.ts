import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 497: kwota do zapłaty po korekcie na minus, odmowa błędnej wpłaty, zwrot dla klienta, zwolnienie przelewu.

describe.skipIf(!DB_URL)('należność po korekcie i kontrola wpłat', () => {
  let db: pg.Pool
  let co: string
  beforeAll(async () => {
    db = pool(10)
    co = (await seedCompany(db)).companyId
  })
  afterAll(() => db?.end())

  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[]) =>
    (await db.query<T>(sql, args)).rows[0]
  const insert = async (table: string, row: Record<string, unknown>) => {
    const keys = Object.keys(row)
    const sql = `insert into ${table} (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning id`
    return (await one<{ id: string }>(sql, Object.values(row))).id
  }
  const invoice = (gross: number, extra: Record<string, unknown> = {}) =>
    insert('sales_invoices', {
      company_id: co,
      number: `FV/${randomUUID().slice(0, 8)}`,
      kind: 'VAT',
      status: 'issued',
      issue_date: '2026-12-01',
      gross_total: gross,
      ...extra,
    })
  const correction = (of: string, gross: number, extra: Record<string, unknown> = {}) =>
    invoice(gross, { kind: 'KOR', corrected_invoice_id: of, ...extra })
  const tx = (amount: number, currency = 'UAH') =>
    insert('bank_transactions', {
      company_id: co,
      booking_date: '2026-12-10',
      amount,
      currency,
      dedupe_key: randomUUID(),
    })
  const call = (fn: string, t: string, expected: number, id: string, amount: number, confirm = false) =>
    db.query(`select ${fn}($1, $2, $3, $4, null, null, $5)`, [
      t,
      co,
      expected,
      JSON.stringify([{ source: 'app', id, amount }]),
      confirm,
    ])
  const match = (t: string, id: string, amount: number, expected = 0, confirm = false) =>
    call('misk_bank_match_sales', t, expected, id, amount, confirm)
  const refund = (t: string, id: string, amount: number, confirm = false) =>
    call('misk_bank_refund_sales', t, 0, id, amount, confirm)
  const inv = (id: string) =>
    one<{ corr: number; paid: number; status: string }>(
      'select corrections_total::float8 as corr, paid_amount::float8 as paid, payment_status as status from sales_invoices where id = $1',
      [id],
    )
  const op = (t: string) =>
    one<{ m: number; status: string }>(
      'select matched_amount::float8 as m, status from bank_transactions where id = $1',
      [t],
    )
  const rows = async (id: string) =>
    (
      await db.query<{ id: string; a: number }>(
        'select id, amount::float8 as a from sales_invoice_payments where invoice_id = $1 order by created_at, amount desc',
        [id],
      )
    ).rows

  it('1217,70 z korektą −492: wpłata 725,70 zamyka fakturę, a anulowana korekta ją otwiera', async () => {
    const f = await invoice(1217.7)
    const k = await correction(f, -492)
    expect(await inv(f)).toEqual({ corr: -492, paid: 0, status: 'unpaid' })
    await match(await tx(725.7), f, 725.7)
    expect(await inv(f)).toEqual({ corr: -492, paid: 725.7, status: 'paid' })
    await db.query("update sales_invoices set status = 'cancelled' where id = $1", [k])
    expect(await inv(f)).toEqual({ corr: 0, paid: 725.7, status: 'partial' })
  })

  it('korekta po wpłacie domyka fakturę; szkic, korekta na plus i odrzucona w KSeF nie liczą się', async () => {
    const f = await invoice(1000)
    await match(await tx(800), f, 800)
    await correction(f, 50)
    await correction(f, -200, { ksef_status: 'rejected' })
    const draft = await correction(f, -200, { status: 'draft', number: null })
    expect(await inv(f)).toEqual({ corr: 0, paid: 800, status: 'partial' })
    await db.query("update sales_invoices set status = 'issued', number = $2 where id = $1", [draft, randomUUID()])
    expect(await inv(f)).toEqual({ corr: -200, paid: 800, status: 'paid' })
  })

  it('korekta faktury pobranej z KSeF działa po numerze KSeF; dwie korekty naraz sumują się', async () => {
    const nr = `KSEF-${randomUUID()}`
    const f = await insert('ksef_imported_invoices', {
      company_id: co,
      ksef_number: nr,
      invoice_number: nr,
      subject_type: 'Subject1',
      gross_amount: 500,
    })
    await Promise.all([-100, -50].map(g => invoice(g, { kind: 'KOR', corrected_ksef_number: nr })))
    const r = await one('select corrections_total::float8 as c from ksef_imported_invoices where id = $1', [f])
    expect(r.c).toBe(-150)
  })

  it('odmawia: anulowana, korekta na minus, pro forma, inna waluta, kwota większa niż do zapłaty', async () => {
    const f = await invoice(100)
    const cases: [string, number, string, string][] = [
      [await invoice(100, { status: 'cancelled' }), 100, 'UAH', 'anulowana'],
      [await correction(f, -10), 10, 'UAH', 'korekta na minus'],
      [await invoice(100, { kind: 'PRO' }), 100, 'UAH', 'pro formą'],
      [await invoice(100, { currency: 'EUR', exchange_rate: 4.2 }), 100, 'UAH', 'w walucie EUR'],
      [f, 100, 'UAH', 'ma do zapłaty 90'],
    ]
    for (const [id, amount, currency, msg] of cases) {
      const t = await tx(100, currency)
      await expect(match(t, id, amount)).rejects.toThrow(msg)
      expect(await op(t)).toEqual({ m: 0, status: 'new' })
      expect(await rows(id)).toEqual([])
    }
  })

  it('dwa równoległe przelewy na tę samą fakturę: drugi dostaje odmowę, nadpłata tylko po potwierdzeniu', async () => {
    const f = await invoice(123)
    const [a, b] = [await tx(123), await tx(123)]
    const r = await Promise.allSettled([match(a, f, 123), match(b, f, 123)])
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect((r.find(x => x.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'MSK01' })
    expect(await inv(f)).toMatchObject({ paid: 123, status: 'paid' })
    await match((await op(a)).m ? b : a, f, 123, 0, true)
    expect(await inv(f)).toMatchObject({ paid: 246, status: 'paid' })
  })

  it('60 + 40 z jednego przelewu to jedna wpłata 100', async () => {
    const f = await invoice(100)
    const t = await tx(100)
    await match(t, f, 60)
    await match(t, f, 40, 60)
    expect((await rows(f)).map(r => r.a)).toEqual([100])
    expect(await inv(f)).toMatchObject({ paid: 100, status: 'paid' })
    expect(await op(t)).toEqual({ m: 100, status: 'matched' })
  })

  it('usunięcie wpłaty zwalnia przelew i można go połączyć ponownie', async () => {
    const f = await invoice(100)
    const t = await tx(100)
    await match(t, f, 100)
    const [p] = await rows(f)
    await db.query('select misk_delete_bank_payment($1, $2)', [p.id, co])
    expect(await op(t)).toEqual({ m: 0, status: 'new' })
    expect(await inv(f)).toMatchObject({ paid: 0, status: 'unpaid' })
    await match(t, f, 100)
    expect(await inv(f)).toMatchObject({ paid: 100, status: 'paid' })
  })

  it('zwrot nadpłaty po korekcie; cofnięcie przywraca stan; zwrot bez korekty wymaga potwierdzenia', async () => {
    const f = await invoice(1217.7)
    await match(await tx(1217.7), f, 1217.7)
    await correction(f, -492)
    const t = await tx(-492)
    await refund(t, f, 492)
    expect(await inv(f)).toEqual({ corr: -492, paid: 725.7, status: 'paid' })
    expect(await op(t)).toEqual({ m: 492, status: 'matched' })
    const bad = await db.query('select 1 from misk_bank_match_mismatches() where bank_transaction_id = $1', [t])
    expect(bad.rowCount).toBe(0)
    await db.query('select misk_bank_unmatch($1, $2, true)', [t, co])
    expect(await inv(f)).toMatchObject({ paid: 1217.7, status: 'paid' })

    const g = await invoice(100)
    await match(await tx(100), g, 100)
    const back = await tx(-100)
    await expect(refund(back, g, 100)).rejects.toMatchObject({ code: 'MSK01' })
    await refund(back, g, 100, true)
    expect(await inv(g)).toMatchObject({ paid: 0, status: 'unpaid' })
    await expect(refund(await tx(-50), g, 50, true)).rejects.toThrow('nie można zwrócić')
  })

  it('zwrot zaliczki opłaconej bez wiersza wpłaty nie gubi zapłaconej kwoty', async () => {
    const f = await invoice(1230, { kind: 'ZAL', payment_status: 'paid', paid_amount: 1230 })
    await correction(f, -230, { kind: 'KOR_ZAL' })
    expect(await inv(f)).toEqual({ corr: -230, paid: 1230, status: 'paid' })
    await refund(await tx(-230), f, 230)
    expect(await inv(f)).toEqual({ corr: -230, paid: 1000, status: 'paid' })
    expect((await rows(f)).map(r => r.a).sort((a, b) => a - b)).toEqual([-230, 1230])
  })
})
