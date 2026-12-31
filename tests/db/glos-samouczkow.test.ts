import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool } from './helpers'

// Migracja 495: jedna płatna synteza na tekst, głos i model, limit dobowy bez przekroczenia przy równoległych próbach.

describe.skipIf(!DB_URL)('zajęcie nagrania samouczka', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(20)
  })
  afterAll(() => db?.end())
  beforeEach(() => db.query('delete from tutorial_voice_clips; delete from tutorial_voice_spend'))

  const claim = async (clip: string, o: { voice?: string; chars?: number; calls?: number; force?: boolean } = {}) =>
    (
      await db.query<{ r: string }>('select misk_tutorial_voice_claim($1, $2, 100, $3, $4, 900, $5) as r', [
        clip,
        o.voice ?? 'g1',
        o.chars ?? 100_000,
        o.calls ?? 500,
        o.force ?? false,
      ])
    ).rows[0].r
  const count = (list: string[], v: string) => list.filter(x => x === v).length
  const done = (clip: string, voice = 'g1') =>
    db.query('update tutorial_voice_clips set voice_key = $2, lease_until = null where clip_id = $1', [clip, voice])

  it('20 równoległych prób tego samego tekstu: jedna synteza', async () => {
    const r = await Promise.all(Array.from({ length: 20 }, () => claim('a')))
    expect([count(r, 'claimed'), count(r, 'busy')]).toEqual([1, 19])
  })

  it('20 różnych tekstów naraz przy limicie znaków albo prób: przechodzi dokładnie tyle, ile wolno', async () => {
    const byChars = await Promise.all(Array.from({ length: 20 }, (_, i) => claim(`z${i}`, { chars: 550 })))
    expect([count(byChars, 'claimed'), count(byChars, 'limit')]).toEqual([5, 15])
    const byCalls = await Promise.all(Array.from({ length: 20 }, (_, i) => claim(`p${i}`, { calls: 8 })))
    expect(count(byCalls, 'claimed')).toBe(3)
    const { rows } = await db.query('select chars, calls from tutorial_voice_spend')
    expect(rows).toEqual([{ chars: 800, calls: 8 }])
  })

  it('nagrany tekst: ten sam głos nie, inny głos albo świadome „jeszcze raz” tak', async () => {
    await claim('a')
    await done('a')
    expect(await claim('a')).toBe('recorded')
    expect(await claim('a', { voice: 'g2' })).toBe('claimed')
    await done('a', 'g2')
    expect(await claim('a', { voice: 'g2', force: true })).toBe('claimed')
  })

  it('przerwane nagranie wraca do kolejki po upływie dzierżawy', async () => {
    await claim('a')
    await db.query("update tutorial_voice_clips set lease_until = now() - interval '1 second'")
    expect(await claim('a')).toBe('claimed')
  })

  it('funkcja i tabele są tylko dla serwera aplikacji', async () => {
    const { rows } = await db.query(
      `select has_function_privilege('authenticated', 'misk_tutorial_voice_claim(text,text,integer,integer,integer,integer,boolean)', 'execute') as f,
              has_table_privilege('anon', 'tutorial_voice_spend', 'select') as t`,
    )
    expect(rows[0]).toEqual({ f: false, t: false })
  })
})
