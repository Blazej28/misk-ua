import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// Przegląd architektury X-13: kolumna klucza obcego bez indeksu oznacza pełny skan tabeli dziecka przy filtrze
// i przy usuwaniu rodzica (ON DELETE CASCADE, np. usunięcie firmy). Migracja 342 dodała brakujące indeksy;
// nowa tabela z kluczem obcym bez indeksu zatrzyma CI – dopisz CREATE INDEX w tej samej migracji.

describe.skipIf(!DB_URL)('indeksy kluczy obcych', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('każdy klucz obcy w public ma indeks zaczynający się od jego kolumn', async () => {
    const { rows } = await db.query<{ fk: string }>(
      `select c.conrelid::regclass::text || '(' || c.conname || ')' as fk
         from pg_constraint c
         join pg_namespace n on n.oid = c.connamespace
        where c.contype = 'f' and n.nspname = 'public'
          and not exists (
            select 1 from pg_index i
             where i.indrelid = c.conrelid
               and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
               and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey
          )
          and array_length(c.conkey, 1) = 1
        order by 1`,
    )
    expect(rows.map(r => r.fk)).toEqual([])
  })
})
