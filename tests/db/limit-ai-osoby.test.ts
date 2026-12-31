import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// (migracja 484): limit kosztu AI osoby bez firmy, z rezerwacją na czas wywołania (audyt 22.12.2026 S04).

const U = 'test-ai-osoba-1'
const OTHER = 'test-ai-osoba-2'

describe.skipIf(!DB_URL)('reserve_ai_user_budget', () => {
  let db: pg.Pool
  const clean = () => db.query(`delete from public.ai_token_usage where user_id = any($1)`, [[U, OTHER]])
  beforeAll(async () => {
    db = pool(10)
    await db.query(
      `insert into public.users (id, email, name) values ($1, 'ai1@test.local', 'A'), ($2, 'ai2@test.local', 'B')
       on conflict (id) do nothing`,
      [U, OTHER],
    )
  })
  afterAll(async () => {
    await clean()
    await db.query(`delete from public.users where id = any($1)`, [[U, OTHER]])
    await db.end()
  })
  const reserve = async (limit: number, hold: number, parallel = 100, user = U) =>
    (
      await db.query<{ reservation_id: string | null; reason: string }>(
        `select * from public.reserve_ai_user_budget($1, 'test', now() - interval '1 day', $2, $3, $4)`,
        [user, limit, hold, parallel],
      )
    ).rows[0]
  const release = () => db.query(`delete from public.ai_user_reservations where user_id = any($1)`, [[U, OTHER]])

  it('równoległe wywołania nie przekraczają limitu', async () => {
    const rows = await Promise.all(Array.from({ length: 30 }, () => reserve(1, 0.1)))
    expect(rows.filter(r => r.reason === 'ok')).toHaveLength(10)
    expect(rows.filter(r => r.reason === 'limit' && r.reservation_id === null)).toHaveLength(20)
    expect((await reserve(1, 0.1, 100, OTHER)).reason).toBe('ok')
    await release()
  })

  it('limit wywołań naraz; porzucona rezerwacja przestaje się liczyć po 10 minutach', async () => {
    expect((await reserve(10, 0.1, 1)).reason).toBe('ok')
    expect((await reserve(10, 0.1, 1)).reason).toBe('busy')
    await db.query(`update public.ai_user_reservations set created_at = now() - interval '11 minutes'`)
    expect((await reserve(10, 0.1, 1)).reason).toBe('ok')
    await release()
  })

  it('liczy koszt osoby z doby bez firmy, nie koszt firm ani starszy', async () => {
    await db.query(
      `insert into public.ai_token_usage (company_id, user_id, source, cost_usd, created_at) values
         ('test-ai-f', $1, 'test', 50, now()), (null, $1, 'test', 50, now() - interval '2 days'),
         (null, $2, 'test', 50, now()), (null, $1, 'test', 0.9, now())`,
      [U, OTHER],
    )
    expect((await reserve(1, 0.1)).reason).toBe('ok')
    expect((await reserve(1, 0.1)).reason).toBe('limit')
    await release()
    await clean()
  })

  it('funkcja i tabela niedostępne dla anon i authenticated', async () => {
    const sig = 'public.reserve_ai_user_budget(text,text,timestamptz,numeric,numeric,integer)'
    for (const role of ['anon', 'authenticated']) {
      const { rows } = await db.query(
        `select has_function_privilege($1, $2, 'execute') as f, has_table_privilege($1, 'public.ai_user_reservations', 'select') as t`,
        [role, sig],
      )
      expect(rows[0], role).toEqual({ f: false, t: false })
    }
  })
})
