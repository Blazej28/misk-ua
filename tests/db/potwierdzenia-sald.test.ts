import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Rejestr potwierdzeń sald (migracja 527): jedna prośba na dzień, niepowtarzalny numer, brak dostępu z przeglądarki.
describe.skipIf(!DB_URL)('potwierdzenia sald', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  it('druga prośba na ten sam dzień i powtórzony numer nie przechodzą, a odpowiedzi może być kilka', async () => {
    const { companyId } = await seedCompany(db)
    const add = (direction: string, number: string) =>
      db.query(
        `insert into balance_confirmations (company_id, direction, number, on_date, party_key, party_name, source, status, verified_by_name)
         values ($1, $2, $3, '2026-12-31', 'nip:1', 'Klient', 'faktury', $4, 'Anna')`,
        [companyId, direction, number, direction === 'out' ? 'printed' : 'agreed'],
      )
    await add('out', 'PS/2026/001')
    await expect(add('out', 'PS/2026/002')).rejects.toThrow(/balance_confirmations_out_uidx/)
    await add('in', 'OPS/2026/001')
    await add('in', 'OPS/2026/002')
    await expect(add('in', 'OPS/2026/002')).rejects.toThrow(/duplicate/)
  })

  it('tabela jest niedostępna dla przeglądarki', async () => {
    const r = await db.query(
      `select has_table_privilege(r, 'public.balance_confirmations', 'select') as ok
         from unnest(array['anon', 'authenticated']) r`,
    )
    expect(r.rows.every(x => x.ok === false)).toBe(true)
  })
})
