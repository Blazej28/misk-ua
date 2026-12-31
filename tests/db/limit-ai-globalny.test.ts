import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// (migracja 440): globalny dzienny limit AI MiSK liczy sumę kosztu (USD) wszystkich firm i kosztu platformy (company_id null).

describe.skipIf(!DB_URL)('ai_global_cost_usd_since', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('sumuje koszt wszystkich firm i bez firmy, tylko od podanej chwili', async () => {
    const c = await db.connect()
    try {
      await c.query('begin')
      const before = await c.query<{ s: string }>(
        `select public.ai_global_cost_usd_since(now() - interval '1 day') as s`,
      )
      await c.query(
        `insert into public.ai_token_usage (company_id, source, input_tokens, output_tokens, cost_usd, created_at) values
           ('test-ai-g1', 'test', 100, 20, 1.25, now()),
           ('test-ai-g2', 'test', 5, null, null, now() - interval '1 hour'),
           (null, 'test', 7, 3, 0.5, now()),
           ('test-ai-g1', 'test', 1000000, 0, 99, now() - interval '2 days')`,
      )
      const { rows } = await c.query<{ s: string }>(
        `select public.ai_global_cost_usd_since(now() - interval '1 day') as s`,
      )
      expect(Number(rows[0].s) - Number(before.rows[0].s)).toBeCloseTo(1.75, 6)
    } finally {
      await c.query('rollback')
      c.release()
    }
  })

  it('niedostępna dla anon i authenticated', async () => {
    const { rows } = await db.query<{ anon: boolean; auth: boolean }>(
      `select has_function_privilege('anon', 'public.ai_global_cost_usd_since(timestamptz)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.ai_global_cost_usd_since(timestamptz)', 'execute') as auth`,
    )
    expect(rows[0]).toEqual({ anon: false, auth: false })
  })
})
