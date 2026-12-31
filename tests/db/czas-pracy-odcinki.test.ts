import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Billing Chaos 22.12.2026, CH-T01 i CH-T03 na prawdziwym Postgresie (migracja 488).
describe.skipIf(!DB_URL)('office_time_segments_add', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(10)
  })
  afterAll(() => db?.end())

  const seg = (company_id: string, started_at: string, ended_at: string, office_key = 'biuro', id = randomUUID()) => ({
    id,
    company_id,
    office_key,
    started_at,
    ended_at,
  })
  const add = async (user: string, segments: object[]) =>
    (
      await db.query<{ segment_id: string; credited: number; duplicate: boolean }>(
        `select * from office_time_segments_add($1, $2::jsonb, 'Europe/Warsaw')`,
        [user, JSON.stringify(segments)],
      )
    ).rows
  const days = async (user: string) =>
    (
      await db.query<{ d: string; office_key: string; seconds: number }>(
        `select work_date::text d, office_key, seconds from office_time_auto where user_id = $1 order by 1, 2`,
        [user],
      )
    ).rows.map(r => [r.d, r.office_key, r.seconds])

  it('T05: ten sam odcinek wysłany wielokrotnie, także równolegle, liczy się raz', async () => {
    const { companyId, userId } = await seedCompany(db)
    const s = seg(companyId, '2026-12-22T10:00:00Z', '2026-12-22T10:01:00Z')
    await Promise.all(Array.from({ length: 8 }, () => add(userId, [s])))
    expect((await add(userId, [s]))[0]).toMatchObject({ credited: 60, duplicate: true })
    expect(await days(userId)).toEqual([['2026-12-22', 'biuro', 60]])
  })

  it('dwa okna naraz: nachodzące odcinki to jeden czas, także przy dwóch klientach', async () => {
    const { companyId, userId } = await seedCompany(db)
    const other = await seedCompany(db)
    await Promise.all([
      add(userId, [seg(companyId, '2026-12-22T10:00:00Z', '2026-12-22T10:01:00Z')]),
      add(userId, [seg(companyId, '2026-12-22T10:00:00Z', '2026-12-22T10:01:00Z')]),
      add(userId, [seg(other.companyId, '2026-12-22T10:00:30Z', '2026-12-22T10:01:30Z')]),
    ])
    const total = (await days(userId)).reduce((a, r) => a + Number(r[2]), 0)
    expect(total).toBe(90)
  })

  it('T06: dwa biura tej samej osoby i klienta mają osobne wiersze', async () => {
    const { companyId, userId } = await seedCompany(db)
    await add(userId, [
      seg(companyId, '2026-12-22T10:00:00Z', '2026-12-22T10:01:00Z', 'biuro-1'),
      seg(companyId, '2026-12-22T10:01:00Z', '2026-12-22T10:03:00Z', 'biuro-2'),
    ])
    expect(await days(userId)).toEqual([
      ['2026-12-22', 'biuro-1', 60],
      ['2026-12-22', 'biuro-2', 120],
    ])
  })

  it('T09: praca przez północ na przełomie roku dzieli się na 50 s i 10 s według czasu polskiego', async () => {
    const { companyId, userId } = await seedCompany(db)
    // 31.12.2026 23:59:10 – 1.01.2027 00:00:10 w Warszawie (UTC+1)
    await add(userId, [seg(companyId, '2026-12-31T22:59:10Z', '2026-12-31T23:00:10Z')])
    expect(await days(userId)).toEqual([
      ['2026-12-31', 'biuro', 50],
      ['2027-01-01', 'biuro', 10],
    ])
  })

  it('zmiana czasu: północ w lecie (UTC+2) i godzina cofnięta w październiku', async () => {
    const { companyId, userId } = await seedCompany(db)
    await add(userId, [
      seg(companyId, '2026-06-30T21:59:30Z', '2026-06-30T22:00:30Z'),
      seg(companyId, '2026-10-25T00:59:30Z', '2026-10-25T01:00:30Z'),
    ])
    expect(await days(userId)).toEqual([
      ['2026-06-30', 'biuro', 30],
      ['2026-07-01', 'biuro', 30],
      ['2026-10-25', 'biuro', 60],
    ])
  })

  it('stara funkcja (poprzednia wersja aplikacji) dalej dolicza, do sumy bez biura', async () => {
    const { companyId, userId } = await seedCompany(db)
    await db.query(`select office_time_auto_add($1, $2, '2026-12-22', 60)`, [userId, companyId])
    await db.query(`select office_time_auto_add($1, $2, '2026-12-22', 60)`, [userId, companyId])
    expect(await days(userId)).toEqual([['2026-12-22', '', 120]])
  })

  it('zalogowany klient bazy (anon, authenticated) nie czyta ani nie zapisuje odcinków', async () => {
    const { rows } = await db.query<{ t: boolean; f: boolean }>(
      `select bool_or(has_table_privilege(r, 'public.office_time_segments', 'select')) t,
              bool_or(has_function_privilege(r, 'public.office_time_segments_add(text, jsonb, text)', 'execute')) f
         from unnest(array['anon', 'authenticated']) r`,
    )
    expect(rows[0]).toEqual({ t: false, f: false })
  })
})
