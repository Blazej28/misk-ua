import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// P9 (migracja 395): koszt godziny pracownika ma klucz (office_key, user_id) –
// dwa biura mogą mieć różne stawki tej samej osoby, a jedno biuro ma najwyżej jedną.

describe.skipIf(!DB_URL)('office_staff_rates per biuro', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('dwa biura – dwie stawki tej samej osoby; to samo biuro – konflikt klucza', async () => {
    const { userId } = await seedCompany(db, 'Stawki test')
    await db.query(
      `insert into office_staff_rates (office_key, user_id, hourly_cost) values ('biuro-Y', $1, 50), ('biuro-Z', $1, 87.65)`,
      [userId],
    )
    const { rows } = await db.query<{ office_key: string; hourly_cost: string }>(
      'select office_key, hourly_cost from office_staff_rates where user_id = $1 order by office_key',
      [userId],
    )
    expect(rows.map(r => [r.office_key, Number(r.hourly_cost)])).toEqual([
      ['biuro-Y', 50],
      ['biuro-Z', 87.65],
    ])
    await expect(
      db.query(`insert into office_staff_rates (office_key, user_id, hourly_cost) values ('biuro-Y', $1, 1)`, [userId]),
    ).rejects.toThrow(/duplicate key/)
  })
})
