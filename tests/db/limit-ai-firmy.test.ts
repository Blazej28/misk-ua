import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// (migracja 391): dzienny limit AI na firmę liczy sumę tokenów w bazie (bez ucięcia 1000 wierszy PostgREST).

describe.skipIf(!DB_URL)('ai_company_tokens_since', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('sumuje tokeny tylko tej firmy i tylko od podanej chwili, także > 1000 wierszy', async () => {
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query(
        `insert into public.ai_token_usage (company_id, source, input_tokens, output_tokens, created_at)
         select 'test-ai-a', 'test', 10, 5, now() - interval '1 hour' from generate_series(1, 1500)`,
      )
      await c.query(
        `insert into public.ai_token_usage (company_id, source, input_tokens, output_tokens, created_at) values
           ('test-ai-a', 'test', 1000000, null, now() - interval '2 days'),
           ('test-ai-b', 'test', 777, 0, now())`,
      )
      const { rows } = await c.query<{ a: string; b: string; none: string }>(
        `select public.ai_company_tokens_since('test-ai-a', now() - interval '1 day') as a,
                public.ai_company_tokens_since('test-ai-b', now() - interval '1 day') as b,
                public.ai_company_tokens_since('test-ai-brak', now() - interval '1 day') as none`,
      )
      expect(Number(rows[0].a)).toBe(1500 * 15)
      expect(Number(rows[0].b)).toBe(777)
      expect(Number(rows[0].none)).toBe(0)
    } finally {
      await c.query('rollback')
      c.release()
    }
  })

  it('niedostępna dla anon i authenticated', async () => {
    const { rows } = await db.query<{ anon: boolean; auth: boolean }>(
      `select has_function_privilege('anon', 'public.ai_company_tokens_since(text, timestamptz)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.ai_company_tokens_since(text, timestamptz)', 'execute') as auth`,
    )
    expect(rows[0]).toEqual({ anon: false, auth: false })
  })
})
