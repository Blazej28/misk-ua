import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany, uid } from './helpers'

// Migracja 510: sprzedaż dań i ruchy magazynu razem albo wcale, ponowienie bez drugiego zapisu, zdarzenie dla jednego
// procesu naraz.

describe.skipIf(!DB_URL)('receptury i kolejka zdarzeń', () => {
  let db: pg.Pool
  let co: string
  let item: string
  beforeAll(async () => {
    db = pool(20)
    co = (await seedCompany(db)).companyId
    item = (
      await db.query(
        `insert into warehouse_items (company_id, item_key, name) values ($1, 'maka', 'Mąka') returning id`,
        [co],
      )
    ).rows[0].id
  })
  afterAll(() => db?.end())

  const lines = [{ recipe_id: randomUUID(), name: 'Pierogi', portions: 10 }]
  const save = async (key: string | null, items = [item], company = co) =>
    (
      await db.query(`select * from misk_save_recipe_sale($1, '2026-12-23', $2, $3, 'u', $4)`, [
        company,
        JSON.stringify(lines),
        JSON.stringify(items.map((item_id, i) => ({ item_id, qty: 1.5, line_no: i + 1 }))),
        key,
      ])
    ).rows[0]
  const count = async (company = co) =>
    (
      await db.query(
        `select (select count(*) from recipe_sales where company_id = $1)::int as sales,
                (select count(*) from warehouse_moves where company_id = $1)::int as moves`,
        [company],
      )
    ).rows[0]
  const undo = async (id: string, company = co) =>
    (await db.query('select misk_delete_recipe_sale($1, $2) as ok', [company, id])).rows[0].ok

  it('20 ponowień naraz daje jedną sprzedaż i jedno wydanie, a cofnięcie usuwa jedno i drugie', async () => {
    const key = randomUUID()
    const r = await Promise.all(Array.from({ length: 20 }, () => save(key)))
    expect(new Set(r.map(x => x.o_id)).size).toBe(1)
    expect(r.filter(x => x.o_new)).toHaveLength(1)
    expect(r.every(x => x.o_moves === 1)).toBe(true)
    expect(await count()).toEqual({ sales: 1, moves: 1 })
    const undone = await Promise.all(Array.from({ length: 5 }, () => undo(r[0].o_id)))
    expect(undone.filter(Boolean)).toHaveLength(1)
    expect(await count()).toEqual({ sales: 0, moves: 0 })
  })

  it('błąd wydania z magazynu wycofuje całą sprzedaż, a ponowienie z tym samym kluczem działa', async () => {
    const key = randomUUID()
    await expect(save(key, [item, randomUUID()])).rejects.toMatchObject({ code: '23503' })
    expect(await count()).toEqual({ sales: 0, moves: 0 })
    const s = await save(key)
    expect(s.o_new).toBe(true)
    await undo(s.o_id)
  })

  it('bez klucza każdy zapis jest osobny, a inna firma nie cofnie cudzej sprzedaży', async () => {
    const [a, b] = [await save(null), await save(null)]
    expect(a.o_id).not.toBe(b.o_id)
    expect(await undo(a.o_id, uid('inna'))).toBe(false)
    expect(await count()).toEqual({ sales: 2, moves: 2 })
    await Promise.all([undo(a.o_id), undo(b.o_id)])
  })

  it('błąd przy cofaniu ruchów zostawia sprzedaż', async () => {
    const s = await save(randomUUID())
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query(`create function pg_temp.stop() returns trigger language plpgsql as $$ begin raise 'stop'; end $$`)
      await c.query(
        `create trigger t_stop before delete on warehouse_moves for each row execute function pg_temp.stop()`,
      )
      await c.query('savepoint s')
      await expect(c.query('select misk_delete_recipe_sale($1, $2)', [co, s.o_id])).rejects.toThrow('stop')
      await c.query('rollback to s')
      expect((await c.query('select 1 from recipe_sales where id = $1', [s.o_id])).rowCount).toBe(1)
    } finally {
      await c.query('rollback')
      c.release()
    }
    await undo(s.o_id)
  })

  it('20 procesów naraz: zdarzenie zajmuje jeden', async () => {
    const { id } = (
      await db.query(`insert into domain_events (type, key) values ('file.delete', $1) returning id`, [randomUUID()])
    ).rows[0]
    const claim = () =>
      db.query(
        `update domain_events set attempts = 1, locked_until = now() + interval '10 min'
          where id = $1 and attempts = 0 and processed_at is null and locked_until < now() returning id`,
        [id],
      )
    const r = await Promise.all(Array.from({ length: 20 }, claim))
    expect(r.filter(x => x.rowCount)).toHaveLength(1)
    await db.query('delete from domain_events where id = $1', [id])
  })

  it('funkcje są tylko dla serwera aplikacji', async () => {
    const { rows } = await db.query(
      `select p.proname, has_function_privilege('anon', p.oid, 'execute') as a,
              has_function_privilege('authenticated', p.oid, 'execute') as b
         from pg_proc p where p.proname in ('misk_save_recipe_sale', 'misk_delete_recipe_sale')`,
    )
    expect(rows).toHaveLength(2)
    expect(rows.every(r => !r.a && !r.b)).toBe(true)
  })
})
