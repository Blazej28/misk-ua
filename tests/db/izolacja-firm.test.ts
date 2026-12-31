import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Przegląd architektury, etap 2.7 / J-01: druga linia obrony w bazie. Aplikacja łączy się kluczem service role,
// więc klucz publiczny (anon) i rola authenticated nie mogą czytać ani pisać żadnej tabeli, a każda tabela
// ma włączone RLS. Nowa tabela bez RLS albo z grantem dla anon zatrzyma CI.

describe.skipIf(!DB_URL)('izolacja firm w bazie', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(5)
  })
  afterAll(() => db?.end())

  it('każda tabela w public ma włączone RLS', async () => {
    const { rows } = await db.query<{ table: string }>(
      `select c.relname as table from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1`,
    )
    expect(rows.map(r => r.table)).toEqual([])
  })

  it('anon nie ma uprawnień do żadnej tabeli; authenticated tylko SELECT tam, gdzie jest polityka misk_user_read', async () => {
    const { rows } = await db.query<{ grantee: string; table_name: string; privilege_type: string }>(
      `select grantee, table_name, privilege_type from information_schema.role_table_grants
        where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3`,
    )
    // Odczyt z tokenem użytkownika (J-01, lib/supabase/user-client.ts): lista rośnie świadomie, razem z polityką
    const USER_READ = ['invoice_contractors', 'ksef_imported_invoices', 'sales_invoices']
    expect(rows).toEqual(USER_READ.map(t => ({ grantee: 'authenticated', table_name: t, privilege_type: 'SELECT' })))
    const { rows: pol } = await db.query<{ table: string; qual: string }>(
      `select tablename as table, qual from pg_policies
        where schemaname = 'public' and policyname = 'misk_user_read' and cmd = 'SELECT'
          and roles @> array['authenticated']::name[] order by 1`,
    )
    expect(pol.map(p => p.table)).toEqual(USER_READ)
    for (const p of pol) expect(p.qual).toContain('misk_user_company_ids()')
  })

  it('anon nie wywoła żadnej funkcji poza funkcjami wyzwalaczy', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')
          and p.prorettype <> 'trigger'::regtype order by 1`,
    )
    expect(rows.map(r => r.name)).toEqual([])
  })

  it('anon nie odczyta danych firmy nawet z danymi w tabeli', async () => {
    const { companyId } = await seedCompany(db)
    const client = await db.connect()
    try {
      await client.query('begin')
      await client.query('set local role anon')
      await expect(client.query('select id from companies where id = $1', [companyId])).rejects.toMatchObject({
        code: '42501',
      })
    } finally {
      await client.query('rollback')
      client.release()
    }
  })
})
