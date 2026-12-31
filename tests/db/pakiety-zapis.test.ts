import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany, uid } from './helpers'

// Reaudyt 360° z 22.12.2026, NEW-PKG-01–03: cennik, przydział pakietu i szkic faktury w całości albo wcale (migracja 487).

describe.skipIf(!DB_URL)('zapis pakietów w transakcji', () => {
  let db: pg.Pool
  let seller: string
  beforeAll(async () => {
    db = pool(20)
    seller = (await seedCompany(db)).companyId
  })
  afterAll(() => db?.end())

  const rows = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows
  const count = async (table: string, col: string, id: unknown) =>
    Number((await rows(`select count(*) as n from ${table} where ${col} = $1`, [id]))[0].n)

  /** Dwa pakiety 649/299 z ceną od 2026-01. */
  const seedPackages = async () => {
    const codes = [uid('pkg-a'), uid('pkg-b')]
    for (const [i, net] of [649, 299].entries()) {
      await db.query('insert into misk_packages (code, name, price_net) values ($1, $1, $2)', [codes[i], net])
      await db.query(
        "insert into misk_package_prices (package_code, valid_from, name, price_net) values ($1, '2026-01-01', $1, $2)",
        [codes[i], net],
      )
    }
    return codes
  }
  const pkg = (code: string, net: number, over = {}) => ({
    code,
    name: code,
    price_net: net,
    yearly_months: 10,
    included_gb: 5,
    included_wa: 1,
    included_questions: 1,
    included_docs: 1,
    included_photos: 1,
    description: null,
    active: true,
    ...over,
  })
  const save = (list: unknown[], from: string, c: pg.Pool | pg.PoolClient = db) =>
    c.query("select misk_save_packages($1, $2, 'op')", [JSON.stringify(list), from])
  const catalogue = async (codes: string[]) =>
    (await rows('select price_net::float8 as p from misk_packages where code = any($1) order by code', [codes])).map(
      r => r.p,
    )
  const history = async (codes: string[]) =>
    (
      await rows(
        `select price_net::float8 as p from misk_package_prices where package_code = any($1) order by package_code, valid_from`,
        [codes],
      )
    ).map(r => r.p)

  /** Awaria bazy przy zapisie wiersza spełniającego warunek; wyzwalacz znika z transakcją próby. */
  const failing = async (table: string, when: string, run: (c: pg.PoolClient) => Promise<unknown>) => {
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query(
        "create or replace function pg_temp.awaria() returns trigger language plpgsql as $$ begin raise exception 'awaria'; end $$",
      )
      await c.query(
        `create trigger zz_awaria before insert or update on ${table} for each row when (${when}) execute function pg_temp.awaria()`,
      )
      await c.query('savepoint proba')
      await expect(run(c)).rejects.toThrow('awaria')
      await c.query('rollback to savepoint proba')
      await c.query(`drop trigger zz_awaria on ${table}`)
      await c.query('commit')
    } catch (e) {
      await c.query('rollback')
      throw e
    } finally {
      c.release()
    }
  }

  it('PKG-SAVE: normalny zapis, a przy awarii pierwszej i drugiej pozycji nic się nie zmienia', async () => {
    const codes = await seedPackages()
    const next = [pkg(codes[0], 749), pkg(codes[1], 399)]
    for (const [table, col] of [
      ['misk_package_prices', 'package_code'],
      ['misk_packages', 'code'],
    ])
      for (const code of codes) {
        await failing(table, `new.${col} = '${code}'`, c => save(next, '2027-02-01', c))
        expect(await catalogue(codes)).toEqual([649, 299])
        expect(await history(codes)).toEqual([649, 299])
      }
    await save(next, '2027-02-01')
    expect(await catalogue(codes)).toEqual([749, 399])
    expect(await history(codes)).toEqual([649, 749, 299, 399])
  })

  it('zmiana limitów bez nowej ceny, wcześniejszy miesiąc i nieznany pakiet odrzucone w całości', async () => {
    const codes = await seedPackages()
    await save([pkg(codes[0], 649, { included_gb: 77 })], '2027-02-01')
    expect(await history(codes)).toEqual([649, 299])
    await save([pkg(codes[0], 700)], '2027-06-01')
    await expect(save([pkg(codes[1], 1), pkg(codes[0], 710)], '2027-05-01')).rejects.toThrow(
      'od 06.2027 jest już nowsza cena',
    )
    await expect(save([pkg(codes[1], 1), pkg(uid('brak'), 5)], '2027-07-01')).rejects.toThrow()
    expect(await catalogue(codes)).toEqual([700, 299])
  })

  it('20 równoległych zapisów: katalog zgodny z ostatnią ceną w historii', async () => {
    const codes = await seedPackages()
    await Promise.all(
      Array.from({ length: 20 }, (_, n) => {
        const list = [pkg(codes[0], 700 + n), pkg(codes[1], 300 + n)]
        return save(n % 2 ? list : list.reverse(), '2027-02-01')
      }),
    )
    const [a, b] = await catalogue(codes)
    expect(await history(codes)).toEqual([649, a, 299, b])
  })

  it('przydział pakietu: bez wpisu w historii nie ma zmiany; wybór firmy nie rusza ceny indywidualnej', async () => {
    const [code] = await seedPackages()
    const { companyId } = await seedCompany(db)
    const set = (row: object, c: pg.Pool | pg.PoolClient = db) =>
      c.query("select misk_set_company_package($1, '{\"x\":1}', 'op')", [
        JSON.stringify({
          company_id: companyId,
          package_code: code,
          billing_period: 'month',
          since: '2026-11-01',
          ...row,
        }),
      ])
    const state = async () =>
      (
        await rows(
          'select price_override::float8 as p, discount_pct::float8 as d, billing_period as b, note from misk_company_packages where company_id = $1',
          [companyId],
        )
      )[0]
    await set({ price_override: 500, discount_pct: 10, note: 'umowa' })
    await failing('misk_company_package_history', `new.company_id = '${companyId}'`, c =>
      set({ price_override: 888 }, c),
    )
    expect(await state()).toEqual({ p: 500, d: 10, b: 'month', note: 'umowa' })
    await set({ billing_period: 'year' })
    expect(await state()).toEqual({ p: 500, d: 10, b: 'year', note: 'umowa' })
    await set({ price_override: null, discount_pct: 0, note: null })
    expect(await state()).toEqual({ p: null, d: 0, b: 'month', note: null })
    expect(await count('misk_company_package_history', 'company_id', companyId)).toBe(3)
  })

  const draft = (co: string, replace: string | null = null, c: pg.Pool | pg.PoolClient = db) =>
    c.query('select misk_create_package_invoice($1, $2, $3, $4, $5) as id', [
      JSON.stringify({
        company_id: seller,
        kind: 'VAT',
        status: 'draft',
        buyer_name: co,
        net_total: 649,
        vat_breakdown: [],
      }),
      JSON.stringify([{ position: 1, name: 'Abonament', quantity: 1, unit_price: 649, net: 649 }]),
      JSON.stringify({
        company_id: co,
        month: '2027-02',
        amount_net: 649,
        billing_period: 'month',
        snapshot: { a: 1 },
      }),
      JSON.stringify([
        { kind: 'discount', code_id: null, amount_net: 64.904, currency: 'PLN' },
        { kind: 'credit', code_id: null, amount_net: 0, currency: 'PLN' },
      ]),
      replace,
    ])
  const saved = async (co: string) => {
    const inv = await rows('select id, status, currency, gross_pln from sales_invoices where buyer_name = $1', [co])
    const ids = inv.map(i => i.id)
    const n = async (table: string) =>
      Number((await rows(`select count(*) as n from ${table} where invoice_id = any($1)`, [ids]))[0].n)
    return [
      inv.length,
      await n('sales_invoice_items'),
      await n('misk_package_invoices'),
      await n('referral_invoice_lines'),
    ]
  }

  it('PKG-CRASH: awaria przy pozycjach, znaczniku albo odliczeniach nie zostawia nic, ponowienie daje komplet', async () => {
    for (const [table, when] of [
      ['sales_invoice_items', "new.name = 'Abonament'"],
      ['misk_package_invoices', "new.month = '2027-02'"],
      ['referral_invoice_lines', "new.kind = 'discount'"],
    ]) {
      const { companyId } = await seedCompany(db)
      await failing(table, when, c => draft(companyId, null, c))
      expect(await saved(companyId)).toEqual([0, 0, 0, 0])
      expect((await draft(companyId)).rows[0].id).toBeTruthy()
      expect(await saved(companyId)).toEqual([1, 1, 1, 1])
    }
  })

  it('20 równoległych „Przygotuj”: jeden szkic', async () => {
    const { companyId } = await seedCompany(db)
    const r = await Promise.all(Array.from({ length: 20 }, () => draft(companyId)))
    expect(r.filter(x => x.rows[0].id)).toHaveLength(1)
    expect(await saved(companyId)).toEqual([1, 1, 1, 1])
  })

  it('zastąpienie anulowanej faktury miesiąca: raz, i tylko tej wskazanej', async () => {
    const { companyId } = await seedCompany(db)
    const first = (await draft(companyId)).rows[0].id
    expect((await draft(companyId, randomUUID())).rows[0].id).toBeNull()
    const r = await Promise.all(Array.from({ length: 10 }, () => draft(companyId, first)))
    expect(r.filter(x => x.rows[0].id)).toHaveLength(1)
    expect(await saved(companyId)).toEqual([2, 2, 1, 2])
  })

  it('funkcje są tylko dla serwera aplikacji', async () => {
    const r = await rows(
      `select p.proname from pg_proc p where p.proname in ('misk_save_packages', 'misk_set_company_package', 'misk_create_package_invoice')
         and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
              or not has_function_privilege('service_role', p.oid, 'execute'))`,
    )
    expect(r).toEqual([])
  })
})
