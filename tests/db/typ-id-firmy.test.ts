import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// Blue team 18.12.2026 (migracja 447): ksef_xml_runs.current_company_id było uuid, a id firm to tekst
// („company-1780…”) – każdy zapis postępu pobierania XML z KSeF kończył się błędem „invalid input syntax for type uuid”.
// Kolumna z id firmy musi mieć ten sam typ co companies.id.

describe.skipIf(!DB_URL)('typ kolumn z id firmy', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('każda kolumna *company_id* ma typ companies.id', async () => {
    const { rows } = await db.query<{ col: string; typ: string }>(
      `select c.table_name || '.' || c.column_name as col, c.data_type as typ
         from information_schema.columns c
        where c.table_schema = 'public'
          and c.column_name like '%company_id%'
          and c.data_type in ('uuid', 'integer', 'bigint')
          and c.data_type <> (select data_type from information_schema.columns
                               where table_schema = 'public' and table_name = 'companies' and column_name = 'id')
        order by 1`,
    )
    expect(rows).toEqual([])
  })
})
