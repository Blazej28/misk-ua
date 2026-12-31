import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// (migracja 392): dwa indeksy na tych samych kolumnach (kolejność ASC/DESC bez znaczenia dla btree)
// to podwójny koszt każdego zapisu. Nowy duplikat zatrzyma CI – użyj istniejącego indeksu albo ograniczenia UNIQUE.
// Warunek WHERE porównujemy jako tekst (pg_get_expr) – drzewo indpred zawiera pozycje w źródle i różni się między indeksami.

describe.skipIf(!DB_URL)('zdublowane indeksy', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('w public nie ma dwóch indeksów na tych samych kolumnach', async () => {
    const { rows } = await db.query<{ tbl: string; idx: string[] }>(
      `select i.indrelid::regclass::text as tbl, array_agg(i.indexrelid::regclass::text order by 1) as idx
         from pg_index i
         join pg_class c on c.oid = i.indrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
        group by i.indrelid, i.indkey::text, coalesce(pg_get_expr(i.indexprs, i.indrelid), ''),
                 coalesce(pg_get_expr(i.indpred, i.indrelid), '')
       having count(*) > 1
        order by 1`,
    )
    expect(rows).toEqual([])
  })
})
