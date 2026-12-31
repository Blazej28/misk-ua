import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { offsetSum } from '@/lib/invoicing/offset'
import { paymentStatusFor } from '@/lib/invoicing/payments'
import { DB_URL, pool, seedCompany } from './helpers'

// Audyt 360° z 22.12.2026, F03: zajęcie kwoty operacji, wpłaty i statusy faktur w jednej transakcji (migracja 482).

describe.skipIf(!DB_URL)('dopasowanie operacji bankowej w transakcji', () => {
  let db: pg.Pool
  let co: string
  beforeAll(async () => {
    db = pool(20)
    co = (await seedCompany(db)).companyId
  })
  afterAll(() => db?.end())

  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[]) =>
    (await db.query<T>(sql, args)).rows[0]
  const tx = async (amount: number) =>
    (
      await one<{ id: string }>(
        "insert into bank_transactions (company_id, booking_date, amount, dedupe_key) values ($1, '2026-12-10', $2, $3) returning id",
        [co, amount, randomUUID()],
      )
    ).id
  const invoice = async (subject: 'Subject1' | 'Subject2', gross: number, retention = 0) =>
    (
      await one<{ id: string }>(
        `insert into ksef_imported_invoices (company_id, ksef_number, invoice_number, subject_type, gross_amount, currency, payment_status, retention_amount)
         values ($1, $2, $2, $3, $4, 'UAH', 'unpaid', $5) returning id`,
        [co, `KSEF-${randomUUID()}`, subject, gross, retention],
      )
    ).id
  const sales = (t: string, expected: number, parts: unknown[], c: pg.Pool | pg.PoolClient = db) =>
    c.query('select misk_bank_match_sales($1, $2, $3, $4, null, null) as m', [t, co, expected, JSON.stringify(parts)])
  const purchase = (t: string, expected: number, parts: unknown[]) =>
    db.query('select misk_bank_match_purchase($1, $2, $3, $4, null) as m', [t, co, expected, JSON.stringify(parts)])
  const unmatch = (t: string, block = true) => db.query('select misk_bank_unmatch($1, $2, $3) as n', [t, co, block])
  const op = (t: string) =>
    one<{ m: number; status: string; blocked: boolean }>(
      'select matched_amount::float8 as m, status, auto_match_blocked as blocked from bank_transactions where id = $1',
      [t],
    )
  const inv = (i: string) =>
    one<{ paid: number; status: string }>(
      'select coalesce(paid_amount, 0)::float8 as paid, payment_status as status from ksef_imported_invoices where id = $1',
      [i],
    )
  const payments = async (t: string) =>
    Number(
      (
        await one<{ n: string }>(
          `select (select count(*) from sales_invoice_payments where bank_transaction_id = $1)
                + (select count(*) from purchase_invoice_payments where bank_transaction_id = $1) as n`,
          [t],
        )
      ).n,
    )
  const mismatched = async (t: string) =>
    (await db.query('select 1 from misk_bank_match_mismatches() where bank_transaction_id = $1', [t])).rowCount

  it('wpływ na dwie faktury i cofnięcie', async () => {
    const t = await tx(300)
    const [a, b] = [await invoice('Subject1', 100), await invoice('Subject1', 500)]
    const parts = [
      { source: 'ksef', id: a, amount: 100 },
      { source: 'ksef', id: b, amount: 200 },
    ]
    expect(Number((await sales(t, 0, parts)).rows[0].m)).toBe(300)
    expect(await op(t)).toMatchObject({ m: 300, status: 'matched' })
    expect(await inv(a)).toEqual({ paid: 100, status: 'paid' })
    expect(await inv(b)).toEqual({ paid: 200, status: 'partial' })
    expect(await mismatched(t)).toBe(0)
    await unmatch(t)
    expect(await op(t)).toEqual({ m: 0, status: 'new', blocked: true })
    expect(await inv(a)).toEqual({ paid: 0, status: 'unpaid' })
    expect(await payments(t)).toBe(0)
  })

  it('20 równoległych dopasowań tej samej operacji zapisuje dokładnie jedno', async () => {
    const t = await tx(100)
    const ids = await Promise.all(Array.from({ length: 20 }, () => invoice('Subject1', 100)))
    const r = await Promise.allSettled(ids.map(id => sales(t, 0, [{ source: 'ksef', id, amount: 100 }])))
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect(await op(t)).toMatchObject({ m: 100 })
    expect(await payments(t)).toBe(1)
  })

  it('20 równoległych przelewów na jedną fakturę: suma się zgadza, także po równoległym cofnięciu', async () => {
    for (const kind of ['Subject1', 'Subject2'] as const) {
      const i = await invoice(kind, 2000)
      const txs = await Promise.all(Array.from({ length: 20 }, () => tx(kind === 'Subject1' ? 100 : -100)))
      const part = [{ source: 'ksef', id: i, amount: 100 }]
      await Promise.all(txs.map(t => (kind === 'Subject1' ? sales(t, 0, part) : purchase(t, 0, part))))
      expect(await inv(i)).toEqual({ paid: 2000, status: 'paid' })
      // każde „Cofnij” kliknięte dwa razy naraz
      await Promise.all(txs.slice(0, 10).flatMap(t => [unmatch(t), unmatch(t)]))
      expect(await inv(i)).toEqual({ paid: 1000, status: 'partial' })
    }
  })

  it('te same dwie faktury w odwrotnej kolejności nie blokują się nawzajem', async () => {
    const [a, b] = [await invoice('Subject2', 1000), await invoice('Subject2', 1000)]
    const txs = await Promise.all(Array.from({ length: 20 }, () => tx(-100)))
    const pa = { id: a, amount: 50 }
    const pb = { id: b, amount: 50 }
    await Promise.all(txs.map((t, n) => purchase(t, 0, n % 2 ? [pa, pb] : [pb, pa])))
    expect(await inv(a)).toEqual({ paid: 1000, status: 'paid' })
    expect(await inv(b)).toEqual({ paid: 1000, status: 'paid' })
  })

  it('awaria na dowolnym etapie nie zostawia stanu pośredniego', async () => {
    for (const table of ['sales_invoice_payments', 'ksef_imported_invoices', 'bank_transactions']) {
      const t = await tx(100)
      const i = await invoice('Subject1', 100)
      const c = await db.connect()
      try {
        // Wyzwalacz tylko w tej transakcji: błąd dopiero po zapisie do wskazanej tabeli
        await c.query('begin')
        await c.query(
          `create function pg_temp.awaria() returns trigger language plpgsql as $$ begin raise exception 'awaria'; end $$`,
        )
        await c.query(
          `create trigger zz_awaria after insert or update on ${table} for each row execute function pg_temp.awaria()`,
        )
        await expect(sales(t, 0, [{ source: 'ksef', id: i, amount: 100 }], c)).rejects.toThrow('awaria')
      } finally {
        await c.query('rollback')
        c.release()
      }
      expect(await op(t)).toMatchObject({ m: 0, status: 'new' })
      expect(await payments(t)).toBe(0)
      expect(await inv(i)).toEqual({ paid: 0, status: 'unpaid' })
    }
  })

  it('druga pozycja z błędem wycofuje pierwszą; za duża kwota i cudza firma też nic nie zapisują', async () => {
    const t = await tx(-300)
    const [a, b] = [await invoice('Subject2', 200), await invoice('Subject2', 50)]
    await expect(
      purchase(t, 0, [
        { id: a, amount: 200 },
        { id: b, amount: 100 },
      ]),
    ).rejects.toThrow('ma do zapłaty tylko 50')
    await expect(purchase(t, 0, [{ id: a, amount: 301 }])).rejects.toThrow('Do rozliczenia zostało 300.00 UAH')
    await expect(
      db.query('select misk_bank_match_purchase($1, $2, 0, $3, null)', [
        t,
        (await seedCompany(db)).companyId,
        JSON.stringify([{ id: a, amount: 200 }]),
      ]),
    ).rejects.toThrow('Nie znaleziono operacji')
    expect(await payments(t)).toBe(0)
    expect(await inv(a)).toEqual({ paid: 0, status: 'unpaid' })
  })

  it('zapłata z rachunku w innej walucie zajmuje kwotę operacji, a na fakturze kwotę faktury', async () => {
    const t = await tx(-430)
    const i = await invoice('Subject2', 100)
    await purchase(t, 0, [{ id: i, amount: 100, tx_amount: 430 }])
    expect(await op(t)).toMatchObject({ m: 430 })
    expect(await inv(i)).toEqual({ paid: 100, status: 'paid' })
  })

  it('przegląd znajduje zajętą kwotę bez wpłat i wpłatę przy operacji „nowej”, a tej drugiej nie da się rozliczyć ponownie', async () => {
    const orphan = await tx(100)
    await db.query("update bank_transactions set matched_amount = 100, status = 'matched' where id = $1", [orphan])
    expect(await mismatched(orphan)).toBe(1)
    const t = await tx(-100)
    const i = await invoice('Subject2', 500)
    await purchase(t, 0, [{ id: i, amount: 100 }])
    await db.query("update bank_transactions set matched_amount = 0, status = 'new' where id = $1", [t])
    expect(await mismatched(t)).toBe(1)
    await expect(purchase(t, 0, [{ id: i, amount: 100 }])).rejects.toThrow('już zapisaną wpłatę')
  })

  it('SEC-30: podatek i faktura naraz – przelew zajmuje dokładnie jedno z nich', async () => {
    // To samo zajęcie, co claimTxForTax() w lib/tax/payments.ts
    const claimForTax = (t: string) =>
      db.query(
        `update bank_transactions set matched_amount = 100, status = 'matched'
          where id = $1 and status = 'new' and matched_amount = 0 returning id`,
        [t],
      )
    for (let k = 0; k < 20; k++) {
      const t = await tx(-100)
      const i = await invoice('Subject2', 100)
      const forInvoice = () => purchase(t, 0, [{ id: i, amount: 100 }])
      // co druga próba: faktura rusza pierwsza
      const first = k % 2 ? null : forInvoice()
      const [tax, inv] = await Promise.allSettled([claimForTax(t), first ?? forInvoice()])
      const taxWon = tax.status === 'fulfilled' && tax.value.rowCount === 1
      expect(taxWon).toBe(inv.status === 'rejected')
      expect(await payments(t)).toBe(taxWon ? 0 : 1)
      expect(await op(t)).toMatchObject({ m: 100, status: 'matched' })
    }
  })

  it('status i kompensaty liczą się tak samo jak w recalcPayments()', async () => {
    const cases = [
      [{ amount: 60, method: 'transfer', kind: 'payment', note: null }],
      [
        { amount: 30, method: 'compensation', kind: 'payment', note: 'Potrącenie' },
        { amount: 40, method: 'compensation', kind: 'payment', note: 'Коригування FK 1' },
      ],
      [
        { amount: 90, method: 'transfer', kind: 'payment', note: null },
        { amount: 10, method: 'compensation', kind: 'retention_release', note: 'Korekta kaucji' },
      ],
      [{ amount: 99.996, method: 'transfer', kind: 'payment', note: null }],
    ]
    for (const rows of cases) {
      const i = await invoice('Subject1', 100, 10)
      for (const r of rows)
        await db.query(
          "insert into sales_invoice_payments (company_id, ksef_invoice_id, amount, method, kind, note, payment_date) values ($1, $2, $3, $4, $5, $6, '2026-12-05')",
          [co, i, r.amount, r.method, r.kind, r.note],
        )
      await db.query("select misk_recalc_sales_payments('ksef', $1)", [i])
      const paid = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100
      const got = await one<{ paid: number; off: number; status: string; released: boolean; paid_on: boolean }>(
        `select paid_amount::float8 as paid, offset_amount::float8 as off, payment_status as status,
                retention_released_at is not null as released, paid_at is not null as paid_on
           from ksef_imported_invoices where id = $1`,
        [i],
      )
      const status = paymentStatusFor(100, paid)
      const full = status === 'paid'
      expect(got).toEqual({ paid, off: offsetSum(rows), status, released: full, paid_on: full })
    }
  })

  it('funkcje tylko dla serwera', async () => {
    const { rows } = await db.query<{ p: string }>(
      `select p.oid::regprocedure::text as p from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and (p.proname like 'misk_bank_%' or p.proname in ('misk_recalc_sales_payments', 'misk_add_purchase_paid'))
          and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`,
    )
    expect(rows).toEqual([])
  })
})
