import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { obligationStatus } from '@/lib/tax/match'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 540: przelew ↔ podatek, dokument, pożyczka, przedpłata, lista płac, dowód i wizyta zapisują się w jednej
// transakcji. Błąd w ostatnim kroku wycofuje wszystko, a dwa zapisy naraz dają wynik jednego po drugim.

describe.skipIf(!DB_URL)('rozliczenia w jednej transakcji (540)', () => {
  let db: pg.Pool
  let co: string
  let obcy: string
  beforeAll(async () => {
    db = pool(20)
    co = (await seedCompany(db)).companyId
    obcy = (await seedCompany(db, 'Obca')).companyId
    // Awaria w połowie: wyzwalacz działa tylko w sesji z ustawionym misk.test_fail = nazwa tabeli
    await db.query(`create or replace function public.test_540_fail() returns trigger language plpgsql as $$
      begin
        if current_setting('misk.test_fail', true) = tg_table_name then raise exception 'awaria testowa'; end if;
        return new;
      end $$`)
    for (const t of ['tax_obligations', 'bank_transactions', 'booking_waitlist', 'payroll_lists', 'gl_lines'])
      await db.query(`create or replace trigger zz_test_540 before insert or update on public.${t}
        for each row execute function public.test_540_fail()`)
  })
  afterAll(async () => {
    await db?.query('drop function if exists public.test_540_fail() cascade')
    await db?.end()
  })

  // Jak PostgREST: argumenty po nazwach, obiekty jako JSON, tablice tekstu jako tablice
  const callOn = async <T>(c: pg.Pool | pg.PoolClient, name: string, args: Record<string, unknown>): Promise<T> => {
    const keys = Object.keys(args)
    const json = new Set(['p_items', 'p_parts', 'p_patch', 'p_rows', 'p_row', 'p_head', 'p_entries'])
    const values = keys.map(k => (json.has(k) && args[k] !== null ? JSON.stringify(args[k]) : args[k]))
    const { rows } = await c.query(`select ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, values)
    return rows[0].r as T
  }
  const call = <T = unknown>(name: string, args: Record<string, unknown>) => callOn<T>(db, name, args)
  /** Wywołanie, w którym zapis do `table` kończy się błędem (awaria w połowie operacji). */
  const callFailing = async (table: string, name: string, args: Record<string, unknown>) => {
    const c = await db.connect()
    try {
      await c.query("select set_config('misk.test_fail', $1, false)", [table])
      await expect(callOn(c, name, args)).rejects.toThrow('awaria testowa')
    } finally {
      await c.query("select set_config('misk.test_fail', '', false)")
      c.release()
    }
  }
  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) =>
    (await db.query<T>(sql, args)).rows[0]
  const id = async (sql: string, args: unknown[]) => (await one<{ id: string }>(`${sql} returning id`, args)).id
  const many = <T>(n: number, fn: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)))

  const tx = (amount: number, over: { prepaid?: string; company?: string } = {}) =>
    id(
      `insert into bank_transactions (company_id, booking_date, amount, dedupe_key, prepaid_account_id, status)
       values ($1, '2026-12-10', $2, $3, $4, $5)`,
      [over.company ?? co, amount, randomUUID(), over.prepaid ?? null, over.prepaid ? 'matched' : 'new'],
    )
  const op = (t: string) =>
    one<{ m: number; status: string }>(
      'select matched_amount::float8 as m, status from bank_transactions where id = $1',
      [t],
    )
  const FREE = { m: 0, status: 'new' }

  describe('podatki', () => {
    const obligation = (amount: number, company = co, due = '2026-12-28') =>
      id(`insert into tax_obligations (company_id, month, tax_type, amount, due_date) values ($1, $2, 'VAT', $3, $4)`, [
        company,
        `20${String(Math.floor(Math.random() * 80) + 10)}-${randomUUID().slice(0, 4)}`,
        amount,
        due,
      ])
    const ob = (o: string) =>
      one<{ paid: number; status: string }>(
        'select coalesce(paid_amount, 0)::float8 as paid, status from tax_obligations where id = $1',
        [o],
      )
    const link = (t: string, o: string, over: Record<string, unknown> = {}) => ({
      p_tx: t,
      p_company: co,
      p_obligation: o,
      p_expected: 0,
      p_amount: 100,
      p_source: 'manual',
      p_user: null,
      p_from: null,
      ...over,
    })

    it('przypisanie, przepięcie i odpięcie zmieniają przelew i podatek razem', async () => {
      const [t, a, b] = [await tx(-100), await obligation(100), await obligation(300)]
      expect(await call('misk_tax_link', link(t, a))).toBe(true)
      expect([await op(t), await ob(a)]).toEqual([
        { m: 100, status: 'matched' },
        { paid: 100, status: 'paid' },
      ])
      expect(await call('misk_tax_link', link(t, b, { p_from: a }))).toBe(true)
      expect([await ob(a), await ob(b)]).toEqual([
        { paid: 0, status: 'pending' },
        { paid: 100, status: 'partially_paid' },
      ])
      expect(await call('misk_tax_unlink', { p_tx: t, p_company: obcy })).toBeNull()
      expect(await call('misk_tax_unlink', { p_tx: t, p_company: co })).toBe(b)
      expect([await op(t), await ob(b)]).toEqual([FREE, { paid: 0, status: 'pending' }])
      expect(await call('misk_tax_unlink', { p_tx: t, p_company: co })).toBeNull()
    })

    it('awaria przy ostatnim zapisie: przelew zostaje wolny, bez zapłaty', async () => {
      const [t, a] = [await tx(-100), await obligation(100)]
      await callFailing('tax_obligations', 'misk_tax_link', link(t, a))
      expect([await op(t), await ob(a)]).toEqual([FREE, { paid: 0, status: 'pending' }])
      expect(await call('misk_tax_link', link(t, a))).toBe(true)
      await callFailing('tax_obligations', 'misk_tax_unlink', { p_tx: t, p_company: co })
      expect([await op(t), await ob(a)]).toEqual([
        { m: 100, status: 'matched' },
        { paid: 100, status: 'paid' },
      ])
    })

    it('cudze zobowiązanie i cudzy przelew są odrzucane', async () => {
      await expect(call('misk_tax_link', link(await tx(-100), await obligation(100, obcy)))).rejects.toThrow(
        'Nie znaleziono zobowiązania',
      )
      await expect(
        call('misk_tax_link', link(await tx(-100, { company: obcy }), await obligation(100))),
      ).rejects.toThrow('Nie znaleziono operacji')
    })

    it('20 przypisań jednego przelewu naraz: jedna zapłata; faktura nie bierze go drugi raz', async () => {
      const t = await tx(-100)
      const obs = await many(20, () => obligation(100))
      const r = await many(20, i => call<boolean>('misk_tax_link', link(t, obs[i])))
      expect(r.filter(Boolean)).toHaveLength(1)
      expect(await op(t)).toEqual({ m: 100, status: 'matched' })
      const n = await one<{ n: number }>(
        'select count(*)::int as n from tax_obligation_payments where bank_transaction_id = $1',
        [t],
      )
      expect(n.n).toBe(1)
    })

    it('20 przelewów na jedno zobowiązanie naraz: żadna wpłata nie ginie', async () => {
      const o = await obligation(2000)
      const txs = await many(20, () => tx(-100))
      await many(20, i => call('misk_tax_link', link(txs[i], o)))
      expect(await ob(o)).toEqual({ paid: 2000, status: 'paid' })
      await many(10, i => call('misk_tax_unlink', { p_tx: txs[i], p_company: co }))
      expect(await ob(o)).toEqual({ paid: 1000, status: 'partially_paid' })
    })

    it('przepinanie w przeciwne strony naraz nie blokuje się nawzajem', async () => {
      const [a, b] = [await obligation(5000), await obligation(5000)]
      const txs = await many(16, () => tx(-100))
      await many(16, i => call('misk_tax_link', link(txs[i], i % 2 ? a : b)))
      const r = await many(16, i =>
        call<boolean>('misk_tax_link', link(txs[i], i % 2 ? b : a, { p_from: i % 2 ? a : b })),
      )
      expect(r.every(Boolean)).toBe(true)
      expect([(await ob(a)).paid, (await ob(b)).paid]).toEqual([800, 800])
    })

    it('usunięcie zobowiązania zwalnia przelewy; równoczesne przypisanie nie zostawia sieroty', async () => {
      const t = await tx(-100)
      const a = await obligation(100)
      await call('misk_tax_link', link(t, a))
      expect(await call('misk_tax_delete', { p_company: obcy, p_ids: [a] })).toBe(0)
      expect(await op(t)).toEqual({ m: 100, status: 'matched' })
      expect(await call('misk_tax_delete', { p_company: co, p_ids: [a] })).toBe(1)
      expect(await op(t)).toEqual(FREE)
      for (let i = 0; i < 15; i++) {
        const [t2, o] = [await tx(-100), await obligation(100)]
        await Promise.allSettled([
          call('misk_tax_link', link(t2, o)),
          call('misk_tax_delete', { p_company: co, p_ids: [o] }),
        ])
        const n = await one<{ n: number }>(
          'select count(*)::int as n from tax_obligation_payments where bank_transaction_id = $1',
          [t2],
        )
        expect((await op(t2)).status).toBe(n.n ? 'matched' : 'new')
      }
    })

    it('status liczy się tak samo jak obligationStatus() w aplikacji', async () => {
      const today = '2026-12-20'
      for (const due of ['2026-12-10', '2026-12-28'])
        for (const amount of [0, 100, -50])
          for (const paid of [0, 40, 100, 130]) {
            const o = await obligation(amount, co, due)
            if (paid) await call('misk_tax_link', link(await tx(-paid), o, { p_amount: paid }))
            await call('misk_tax_recalc', { p_items: [{ id: o, due }], p_today: today })
            expect({ due, amount, paid, status: (await ob(o)).status }).toEqual({
              due,
              amount,
              paid,
              status: obligationStatus(amount, paid, due, today),
            })
          }
    })
  })

  describe('dokument pod operacją', () => {
    const doc = (t: string | null, amount: number | null) =>
      id('insert into documents (company_id, file_name, bank_transaction_id, amount) values ($1, $2, $3, $4)', [
        co,
        'paragon.jpg',
        t,
        amount,
      ])
    const save = (d: string, patch: unknown, company = co) => ({ p_id: d, p_company: company, p_patch: patch })

    it('przepięcie, zmiana kwoty i usunięcie przeliczają obie operacje', async () => {
      const [a, b, d] = [await tx(-100), await tx(-100), await doc(null, 60)]
      await call('misk_save_document_tx', save(d, { bank_transaction_id: a }))
      expect(await op(a)).toEqual({ m: 60, status: 'matched' })
      const r = await call<{ amount: number }>('misk_save_document_tx', save(d, { bank_transaction_id: b, amount: 70 }))
      expect(Number(r.amount)).toBe(70)
      expect([await op(a), await op(b)]).toEqual([FREE, { m: 70, status: 'matched' }])
      expect(await call('misk_save_document_tx', save(d, null, obcy))).toBeNull()
      await call('misk_save_document_tx', save(d, null))
      expect(await op(b)).toEqual(FREE)
      expect((await db.query('select 1 from documents where id = $1', [d])).rowCount).toBe(0)
    })

    it('awaria przy pokryciu operacji nie zostawia przepiętego dokumentu', async () => {
      const [a, d] = [await tx(-100), await doc(null, 60)]
      await callFailing('bank_transactions', 'misk_save_document_tx', save(d, { bank_transaction_id: a }))
      const row = await one('select bank_transaction_id from documents where id = $1', [d])
      expect(row.bank_transaction_id).toBeNull()
    })

    it('cudza operacja jest odrzucana', async () => {
      const [d, t] = [await doc(null, 10), await tx(-10, { company: obcy })]
      await expect(call('misk_save_document_tx', save(d, { bank_transaction_id: t }))).rejects.toThrow('operacji')
    })

    it('10 dokumentów podpiętych naraz pod jedną operację: pokrycie to ich suma', async () => {
      const t = await tx(-1000)
      const docs = await many(10, () => doc(null, 50))
      await many(10, i => call('misk_save_document_tx', save(docs[i], { bank_transaction_id: t })))
      expect(await op(t)).toEqual({ m: 500, status: 'matched' })
    })
  })

  it('pożyczka: przypięcie i usunięcie wpisu naraz nie zostawia operacji przypiętych do kosza', async () => {
    for (let i = 0; i < 10; i++) {
      const f = await id("insert into company_financing (company_id, lender_name) values ($1, 'Jan')", [co])
      const txs = await many(4, () => tx(100))
      await Promise.allSettled([
        call('misk_financing_pin', { p_company: co, p_financing: f, p_txs: txs }),
        call('misk_financing_delete', { p_company: co, p_financing: f }),
      ])
      for (const t of txs) expect(await op(t)).toEqual(FREE)
    }
  })

  describe('konto przedpłatowe', () => {
    const account = () =>
      id("insert into supplier_prepaid_accounts (company_id, seller_name) values ($1, 'Paliwa')", [co])
    const invoice = (gross: number, company = co) =>
      id(
        `insert into ksef_imported_invoices (company_id, ksef_number, invoice_number, subject_type, gross_amount, currency, payment_status)
         values ($1, $2, $2, 'Subject2', $3, 'UAH', 'unpaid')`,
        [company, `KSEF-${randomUUID()}`, gross],
      )
    const inv = (i: string) =>
      one<{ paid: number; status: string; method: string | null }>(
        `select coalesce(paid_amount, 0)::float8 as paid, payment_status as status, payment_method as method
           from ksef_imported_invoices where id = $1`,
        [i],
      )
    const settle = (acc: string, parts: [string | null, string, number][]) => ({
      p_account: acc,
      p_company: co,
      p_parts: parts.map(([t, i, amount]) => ({ tx: t, invoice: i, amount, date: '2026-12-10', note: 'x' })),
      p_user: null,
    })

    it('ten sam plan zapisany 10 razy naraz rozlicza fakturę raz', async () => {
      const acc = await account()
      const [t, i] = [await tx(-500, { prepaid: acc }), await invoice(100)]
      const r = await many(10, () => call<{ amount: number }>('misk_prepaid_settle', settle(acc, [[t, i, 100]])))
      expect(r.reduce((s, x) => s + Number(x.amount), 0)).toBe(100)
      expect(await inv(i)).toEqual({ paid: 100, status: 'paid', method: 'prepaid' })
      expect((await op(t)).m).toBe(100)
    })

    it('awaria w połowie: faktura i zasilenie bez zmian', async () => {
      const acc = await account()
      const [t, i] = [await tx(-500, { prepaid: acc }), await invoice(100)]
      await callFailing('bank_transactions', 'misk_prepaid_settle', settle(acc, [[null, i, 40], [t, i, 60]])) // prettier-ignore
      expect([(await inv(i)).paid, (await op(t)).m]).toEqual([0, 0])
    })

    it('cudza faktura i zasilenie innego konta są pomijane', async () => {
      const [acc, inne] = [await account(), await account()]
      const [t, t2] = [await tx(-500, { prepaid: acc }), await tx(-500, { prepaid: inne })]
      const [cudza, moja] = [await invoice(100, obcy), await invoice(100)]
      const r = await call('misk_prepaid_settle', settle(acc, [[t, cudza, 100], [t2, moja, 100]])) // prettier-ignore
      expect(r).toEqual({ invoices: 0, amount: 0 })
    })

    it('cofnięcie rozliczenia kliknięte 5 razy odejmuje zapłatę raz', async () => {
      const acc = await account()
      const [t, a, b] = [await tx(-500, { prepaid: acc }), await invoice(100), await invoice(200)]
      await call('misk_prepaid_settle', settle(acc, [[t, a, 100], [t, b, 200]])) // prettier-ignore
      const p = await one<{ id: string }>('select id from purchase_invoice_payments where ksef_invoice_id = $1', [a])
      const r = await many(5, () => call<boolean>('misk_prepaid_unsettle', { p_payment: p.id, p_company: co }))
      expect(r.filter(Boolean)).toHaveLength(1)
      expect((await op(t)).m).toBe(200)
      expect(await inv(a)).toEqual({ paid: 0, status: 'unpaid', method: 'user' })
    })

    it('„Zacznij od tej daty” zeruje rozliczenia i zasilenia', async () => {
      const acc = await account()
      const [t, a] = [await tx(-500, { prepaid: acc }), await invoice(100)]
      await call('misk_prepaid_settle', settle(acc, [[t, a, 100]]))
      const args = { p_account: acc, p_company: co, p_invoices: [a], p_start: '2026-12-01' }
      expect(await call('misk_prepaid_restart', args)).toBe(1)
      expect([await inv(a), (await op(t)).m]).toEqual([{ paid: 0, status: 'unpaid', method: null }, 0])
    })

    it('„To nie przedpłata” działa raz i nie rusza operacji rozliczonej już z fakturą', async () => {
      const acc = await account()
      const [t, a, b] = [await tx(-100, { prepaid: acc }), await invoice(100), await invoice(100)]
      await call('misk_prepaid_settle', settle(acc, [[t, a, 100]]))
      const args = { p_tx: t, p_company: co, p_account: acc }
      expect(await call('misk_prepaid_unmark', args)).toBe(true)
      expect([await op(t), (await inv(a)).paid]).toEqual([FREE, 0])
      await db.query('select misk_bank_match_purchase($1, $2, 0, $3, null)', [
        t,
        co,
        JSON.stringify([{ id: b, amount: 100 }]),
      ])
      expect(await call('misk_prepaid_unmark', args)).toBe(false)
      expect([await op(t), (await inv(b)).paid]).toEqual([{ m: 100, status: 'matched' }, 100])
    })

    it('korekta zakupowa odjęta 10 razy naraz zmniejsza fakturę raz', async () => {
      const [kor, orig] = [await invoice(-30), await invoice(100)]
      const args = {
        p_company: co,
        p_correction: kor,
        p_original: orig,
        p_expected_status: 'unpaid',
        p_delta: 30,
        p_date: '2026-12-10',
      }
      const r = await many(10, () => call<boolean>('misk_settle_purchase_correction', args))
      expect(r.filter(Boolean)).toHaveLength(1)
      expect(await inv(orig)).toMatchObject({ paid: 30, status: 'partial' })
      expect((await inv(kor)).status).toBe('paid')
    })
  })

  describe('listy płac', () => {
    const employee = () =>
      id("insert into employees (company_id, first_name, last_name) values ($1, 'Jan', 'Testowy')", [co])
    const list = (status = 'draft') =>
      id(
        "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end, status) values ($1, $2, '2026-12-01', '2026-12-31', $3)",
        [co, `Lista ${randomUUID()}`, status],
      )
    const entry = (e: string, net: number) => ({ employee_id: e, gross_salary: net + 20, net_salary: net, bonuses: 0 })
    const state = (l: string) =>
      one<{ n: number; net: number; total: number; status: string }>(
        `select count(e.id)::int as n, coalesce(sum(e.net_salary), 0)::float8 as net, l.total_net::float8 as total, l.status
           from payroll_lists l left join payroll_entries e on e.payroll_list_id = l.id where l.id = $1 group by l.id`,
        [l],
      )
    const recalc = (l: string, e: string, net: number) => ({
      p_list: l,
      p_company: co,
      p_rows: [{ ...entry(e, net), company_id: co }],
      p_gross: net + 20,
      p_net: net,
      p_contributions: 0,
    })

    it('10 przeliczeń naraz: suma na liście zgadza się z pozycjami', async () => {
      const [l, e] = [await list(), await employee()]
      await many(10, i => call('misk_recalc_payroll_list', recalc(l, e, 100 + i)))
      const s = await state(l)
      expect(s).toMatchObject({ n: 1, status: 'calculated' })
      expect(s.total).toBe(s.net)
    })

    it('awaria przy sumach: stare pozycje zostają', async () => {
      const [l, e] = [await list(), await employee()]
      await call('misk_recalc_payroll_list', recalc(l, e, 100))
      await callFailing('payroll_lists', 'misk_recalc_payroll_list', recalc(l, e, 200))
      expect(await state(l)).toMatchObject({ n: 1, net: 100, total: 100 })
    })

    it('lista zatwierdzona w trakcie przeliczania zostaje bez zmian', async () => {
      const [l, e] = [await list(), await employee()]
      await call('misk_recalc_payroll_list', recalc(l, e, 100))
      await db.query("update payroll_lists set status = 'approved_by_accountant' where id = $1", [l])
      expect(await call('misk_recalc_payroll_list', recalc(l, e, 200))).toBeNull()
      expect(await state(l)).toMatchObject({ net: 100, total: 100, status: 'approved_by_accountant' })
    })

    it('import z PDF: ten sam plik wgrany dwa razy naraz daje jedną listę, a poprawiony zastępuje pozycje', async () => {
      const e = await employee()
      const args = (over: Record<string, unknown> = {}) => ({
        p_company: co,
        p_list: null,
        p_name: 'LP 12/2026',
        p_head: {
          pay_period_start: '2026-12-01',
          pay_period_end: '2026-12-31',
          payment_date: null,
          status: 'approved_by_accountant',
          notes: 'PDF',
        },
        p_rows: [entry(e, 100)],
        p_seen: [],
        p_drop: [],
        p_user: null,
        ...over,
      })
      const r = await Promise.allSettled([
        call<string>('misk_import_payroll_list', args()),
        call<string>('misk_import_payroll_list', args()),
      ])
      const ok = r.filter(x => x.status === 'fulfilled')
      const bad = r.find(x => x.status === 'rejected') as PromiseRejectedResult
      expect(ok).toHaveLength(1)
      expect(bad.reason.code).toBe('MSK02')
      const l = (ok[0] as PromiseFulfilledResult<string>).value
      expect(await state(l)).toEqual({ n: 1, net: 100, total: 100, status: 'approved_by_accountant' })

      const old = await one<{ id: string }>('select id from payroll_entries where payroll_list_id = $1', [l])
      const fixed = args({ p_list: l, p_rows: [entry(e, 150)], p_seen: [old.id], p_drop: [old.id] })
      await callFailing('payroll_lists', 'misk_import_payroll_list', fixed)
      expect(await state(l)).toMatchObject({ n: 1, net: 100 })
      await call('misk_import_payroll_list', fixed)
      expect(await state(l)).toMatchObject({ n: 1, net: 150, total: 150 })
      // Ktoś zmienił listę po odczycie
      await expect(call('misk_import_payroll_list', fixed)).rejects.toMatchObject({ code: 'MSK02' })
    })
  })

  describe('dowód listy płac', () => {
    const entry = (key: string, amount: number) => ({
      entry: {
        year: 2026,
        journal: 'PLA',
        doc_number: 'LP 12',
        doc_date: '2026-12-31',
        booking_date: '2026-12-31',
        description: 'Lista płac',
        source_key: key,
      },
      lines: [
        { account_number: '404', side: 'Wn', amount },
        { account_number: '231', side: 'Ma', amount },
      ],
    })
    const rows = async (key: string) =>
      (
        await db.query<{ id: string; status: string; sum: number }>(
          `select e.id, e.status, coalesce(sum(l.amount) filter (where l.side = 'Wn'), 0)::float8 as sum
             from gl_entries e left join gl_lines l on l.entry_id = e.id
            where e.company_id = $1 and e.source_key = $2 group by e.id`,
          [co, key],
        )
      ).rows

    it('zastępuje dowód w buforze; awaria i zaksięgowany dowód nie zostawiają dziury', async () => {
      const key = `pay:${randomUUID()}`
      const put = (replace: string | null, amount: number) => ({
        p_company: co,
        p_replace: replace,
        p_entries: [entry(key, amount)],
      })
      const first = await call<string>('misk_gl_replace_entry', put(null, 100))
      await callFailing('gl_lines', 'misk_gl_replace_entry', put(first, 200))
      expect(await rows(key)).toMatchObject([{ id: first, sum: 100 }])
      const r = await Promise.allSettled([
        call('misk_gl_replace_entry', put(first, 200)),
        call('misk_gl_replace_entry', put(first, 200)),
      ])
      expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
      const [now] = await rows(key)
      expect(now).toMatchObject({ sum: 200 })
      await db.query("update gl_entries set status = 'posted' where id = $1", [now.id])
      await expect(call('misk_gl_replace_entry', put(now.id, 300))).rejects.toThrow('właśnie się zmienił')
      expect(await rows(key)).toMatchObject([{ id: now.id, status: 'posted', sum: 200 }])
    })
  })

  describe('propozycja terminu', () => {
    const at = (h: number) => new Date(Date.UTC(2027, 0, 5, h)).toISOString()
    const setup = async () => {
      const resource = await id("insert into booking_resources (company_id, name) values ($1, 'Fotel')", [co])
      const wait = await id(
        "insert into booking_waitlist (company_id, customer_name, date_from, date_to) values ($1, 'Jan', '2027-01-01', '2027-01-31')",
        [co],
      )
      const offer = await id(
        "insert into booking_offers (company_id, expires_at, waitlist_id) values ($1, '2099-01-01', $2)",
        [co, wait],
      )
      return { resource, offer }
    }
    const accept = (offer: string, resource: string, h: number, move: string | null = null) => ({
      p_offer: offer,
      p_company: co,
      p_move: move,
      p_row: { resource_id: resource, starts_at: at(h), ends_at: at(h + 1), block_until: at(h + 1), source: 'link' },
    })
    const offerRow = (o: string) => one('select status, appointment_id from booking_offers where id = $1', [o])
    const visits = async (o: string) =>
      (await db.query('select id from booking_appointments where offer_id = $1', [o])).rows

    it('10 kliknięć naraz: jedna wizyta', async () => {
      const { resource, offer } = await setup()
      const r = await many(10, i =>
        call<{ id: string } | null>('misk_booking_accept_offer', accept(offer, resource, i)),
      )
      const won = r.filter(Boolean)
      expect(won).toHaveLength(1)
      expect(await visits(offer)).toEqual([{ id: won[0]!.id }])
      expect(await offerRow(offer)).toEqual({ status: 'accepted', appointment_id: won[0]!.id })
    })

    it('zajęty termin i awaria w połowie zostawiają propozycję otwartą, bez wizyty', async () => {
      const { resource, offer } = await setup()
      const other = await setup()
      await call('misk_booking_accept_offer', accept(other.offer, resource, 8))
      await expect(call('misk_booking_accept_offer', accept(offer, resource, 8))).rejects.toMatchObject({
        code: '23P01',
      })
      await callFailing('booking_waitlist', 'misk_booking_accept_offer', accept(offer, resource, 10))
      expect(await offerRow(offer)).toEqual({ status: 'open', appointment_id: null })
      expect(await visits(offer)).toEqual([])
    })

    it('przełożenie wizyty z propozycji', async () => {
      const { resource, offer } = await setup()
      const v = (await call<{ id: string }>('misk_booking_accept_offer', accept(offer, resource, 8))).id
      const next = await setup()
      await call('misk_booking_accept_offer', accept(next.offer, resource, 12, v))
      const row = await one<{ starts_at: Date }>('select starts_at from booking_appointments where id = $1', [v])
      expect(row.starts_at.toISOString()).toBe(at(12))
      expect(await offerRow(next.offer)).toEqual({ status: 'accepted', appointment_id: v })
    })
  })

  it('funkcje 540 woła tylko service_role, z ustaloną ścieżką schematów', async () => {
    const { rows } = await db.query<{ f: string; ok: boolean }>(
      `select p.oid::regprocedure::text as f,
              has_function_privilege('service_role', p.oid, 'execute')
              and not has_function_privilege('anon', p.oid, 'execute')
              and not has_function_privilege('authenticated', p.oid, 'execute')
              and not p.prosecdef and p.proconfig::text like '%search_path%' as ok
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname ~ '^misk_(tax_(recalc|link|unlink|delete)|tx_coverage|save_document_tx|financing_(pin|delete)|prepaid_(settle|restart|unsettle|unmark)|settle_purchase_correction|recalc_payroll_list|import_payroll_list|gl_replace_entry|booking_accept_offer)$'`,
    )
    expect(rows).toHaveLength(17)
    expect(rows.filter(r => !r.ok)).toEqual([])
  })
})
