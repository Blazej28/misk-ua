import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany, uid } from './helpers'

// Przegląd architektury J-01: rola authenticated z claimem misk_uid widzi tylko wiersze swoich firm
// (migracja 396, polityki misk_user_read). Tak łączy się lib/supabase/user-client.ts.

describe.skipIf(!DB_URL)('odczyt z tokenem użytkownika (RLS)', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(5)
  })
  afterAll(() => db?.end())

  async function asUser(userId: string | null, sql: string, params: unknown[]) {
    const client = await db.connect()
    try {
      await client.query('begin')
      await client.query('set local role authenticated')
      if (userId) {
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ role: 'authenticated', misk_uid: userId }),
        ])
      }
      return (await client.query(sql, params)).rows
    } finally {
      await client.query('rollback')
      client.release()
    }
  }

  async function contractor(companyId: string, name: string) {
    await db.query('insert into invoice_contractors (company_id, name) values ($1, $2)', [companyId, name])
  }

  it('osoba widzi kontrahentów swojej firmy, a cudzych nie – nawet bez filtra company_id', async () => {
    const a = await seedCompany(db, 'Zefir A')
    const b = await seedCompany(db, 'Zefir B')
    await contractor(a.companyId, 'Kontrahent A')
    await contractor(b.companyId, 'Kontrahent B')
    const rows = await asUser(a.userId, 'select company_id, name from invoice_contractors where company_id = any($1)', [
      [a.companyId, b.companyId],
    ])
    expect(rows).toEqual([{ company_id: a.companyId, name: 'Kontrahent A' }])
  })

  it('bez claimu misk_uid nic nie widać', async () => {
    const a = await seedCompany(db, 'Zefir C')
    await contractor(a.companyId, 'Kontrahent C')
    expect(await asUser(null, 'select id from invoice_contractors where company_id = $1', [a.companyId])).toEqual([])
  })

  it('firma usunięta znika z widoku osoby', async () => {
    const a = await seedCompany(db, 'Zefir D')
    await contractor(a.companyId, 'Kontrahent D')
    await db.query('update companies set deleted_at = now() where id = $1', [a.companyId])
    expect(await asUser(a.userId, 'select id from invoice_contractors where company_id = $1', [a.companyId])).toEqual(
      [],
    )
  })

  it('superadmin widzi wszystkie firmy', async () => {
    const a = await seedCompany(db, 'Zefir E')
    await contractor(a.companyId, 'Kontrahent E')
    // W bazie może być tylko jeden superadmin (users_single_super_admin) – bierzemy istniejącego albo zakładamy
    const found = await db.query<{ id: string }>(`select id from users where role = 'super_admin' limit 1`)
    let admin = found.rows[0]?.id
    if (!admin) {
      admin = uid('u')
      await db.query(`insert into users (id, email, name, role) values ($1, $2, 'Admin', 'super_admin')`, [
        admin,
        `${admin}@example.test`,
      ])
    }
    const rows = await asUser(admin, 'select name from invoice_contractors where company_id = $1', [a.companyId])
    expect(rows).toEqual([{ name: 'Kontrahent E' }])
  })

  it('authenticated nie zapisze ani nie odczyta tabel spoza listy', async () => {
    const a = await seedCompany(db, 'Zefir F')
    await expect(asUser(a.userId, 'select id from companies where id = $1', [a.companyId])).rejects.toMatchObject({
      code: '42501',
    })
    await expect(
      asUser(a.userId, `insert into invoice_contractors (company_id, name) values ($1, 'X')`, [a.companyId]),
    ).rejects.toMatchObject({ code: '42501' })
  })
})
