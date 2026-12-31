import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany, uid } from './helpers'

// Przegląd architektury, etap 2.7: to, czego nie da się sprawdzić na mockach – zachowanie bazy
// przy równoległych żądaniach (numeracja faktur, limit pytań MiSKi) i unikalne indeksy chroniące przed dublami.

describe.skipIf(!DB_URL)('numeracja i limity w bazie', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(30)
  })
  afterAll(() => db?.end())

  it('next_invoice_number: 50 równoległych wywołań daje numery 1…50 bez dziur i dubli', async () => {
    const { companyId } = await seedCompany(db)
    const runs = await Promise.all(
      Array.from({ length: 50 }, () =>
        db.query<{ n: number }>("select next_invoice_number($1, 'FV', '2026-12') as n", [companyId]),
      ),
    )
    const nums = runs.map(r => Number(r.rows[0].n)).sort((a, b) => a - b)
    expect(nums).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))
    // Inna seria i inny okres liczą się od 1
    const other = await db.query<{ n: number }>("select next_invoice_number($1, 'FK', '2026-12') as n", [companyId])
    expect(Number(other.rows[0].n)).toBe(1)
  })

  it('reserve_miska_question: 30 równoległych pytań przy limicie 5 zapisuje dokładnie 5', async () => {
    const { companyId, userId } = await seedCompany(db)
    const since = new Date(Date.now() - 86_400_000).toISOString()
    const runs = await Promise.all(
      Array.from({ length: 30 }, () =>
        db.query<{ usage_id: string | null }>(
          "select * from reserve_miska_question($1, $2, 'company_owner', 'test', 'app', $3, 5, 100)",
          [companyId, userId, since],
        ),
      ),
    )
    expect(runs.filter(r => r.rows[0].usage_id).length).toBe(5)
    const { rows } = await db.query('select count(*)::int as n from ai_assistant_usage where user_id = $1', [userId])
    expect(rows[0].n).toBe(5)
  })

  it('limit firmy działa też dla kilku osób naraz', async () => {
    const { companyId } = await seedCompany(db)
    const since = new Date(Date.now() - 86_400_000).toISOString()
    const users = Array.from({ length: 6 }, () => uid('u'))
    for (const u of users)
      await db.query('insert into users (id, email, name) values ($1, $2, $3)', [u, `${u}@example.test`, 'Test'])
    const runs = await Promise.all(
      users.flatMap(u =>
        Array.from({ length: 5 }, () =>
          db.query<{ usage_id: string | null }>(
            "select * from reserve_miska_question($1, $2, 'employee', 'test', 'app', $3, 100, 7)",
            [companyId, u, since],
          ),
        ),
      ),
    )
    expect(runs.filter(r => r.rows[0].usage_id).length).toBe(7)
  })

  it('zdarzenie domenowe zapisuje się raz, nawet przy równoległym emitowaniu', async () => {
    const key = uid('inv')
    await Promise.all(
      Array.from({ length: 10 }, () =>
        db.query(
          "insert into domain_events (type, key, payload) values ('invoice.issued', $1, '{}') on conflict (type, key) do nothing",
          [key],
        ),
      ),
    )
    const { rows } = await db.query('select count(*)::int as n from domain_events where key = $1', [key])
    expect(rows[0].n).toBe(1)
  })

  it('ten sam plik dwa razy w firmie: drugi zapis odrzucony, w innej firmie dozwolony', async () => {
    const a = await seedCompany(db)
    const b = await seedCompany(db)
    const sha = 'a'.repeat(64)
    const ins = (companyId: string) =>
      db.query('insert into documents (company_id, file_name, file_sha256) values ($1, $2, $3)', [
        companyId,
        'plik.pdf',
        sha,
      ])
    await ins(a.companyId)
    await expect(ins(a.companyId)).rejects.toMatchObject({ code: '23505' })
    await expect(ins(b.companyId)).resolves.toBeTruthy()
  })

  it('faktura cykliczna: jeden wpis na dzień uruchomienia (podwójny cron nie wystawi drugiej)', async () => {
    const { companyId } = await seedCompany(db)
    const { rows: rec } = await db.query<{ id: string }>('select gen_random_uuid() as id')
    const ins = () =>
      db.query(
        "insert into sales_invoices (company_id, recurring_id, recurring_run_date, status) values ($1, $2, '2026-12-01', 'issued')",
        [companyId, rec[0].id],
      )
    const results = await Promise.allSettled([ins(), ins(), ins()])
    expect(results.filter(r => r.status === 'fulfilled').length).toBe(1)
  })

  it('ten sam numer faktury w firmie tylko raz (anulowana nie blokuje)', async () => {
    const { companyId } = await seedCompany(db)
    const ins = (status: string) =>
      db.query("insert into sales_invoices (company_id, number, status) values ($1, 'FV 1/12/2026', $2)", [
        companyId,
        status,
      ])
    await ins('cancelled')
    await ins('issued')
    await expect(ins('issued')).rejects.toMatchObject({ code: '23505' })
  })
})
