import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// migracja 449: przypisanie pracownika do projektu (z rolą na projekcie) łączy tylko pracownika, projekt
// i rolę z „Ról w firmie” tej samej firmy – także gdy kod serwera by się pomylił (izolacja firm w bazie).
// Tabele mają RLS bez polityk dla anon/authenticated: z kluczem użytkownika nie da się ich czytać ani zmieniać.

describe.skipIf(!DB_URL)('przypisania do projektów i role – izolacja firm', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const setup = async () => {
    const { companyId } = await seedCompany(db)
    const one = async (sql: string, args: unknown[]) => (await db.query<{ id: string }>(sql, args)).rows[0].id
    const project = await one("insert into projects (company_id, name) values ($1, 'Zielone 8') returning id", [
      companyId,
    ])
    const worker = await one(
      "insert into site_workers (company_id, name, phone) values ($1, 'Jan', '+48600100200') returning id",
      [companyId],
    )
    const role = await one(
      "insert into company_custom_roles (company_id, name, base_role) values ($1, 'Brygadzista', 'employee') returning id",
      [companyId],
    )
    return { companyId, project, worker, role }
  }

  it('przypisanie z rolą tej samej firmy się zapisuje', async () => {
    const a = await setup()
    const { rows } = await db.query(
      `insert into site_worker_assignments (company_id, worker_id, project_id, role_name, custom_role_id)
       values ($1, $2, $3, 'Brygadzista', $4) returning role_name`,
      [a.companyId, a.worker, a.project, a.role],
    )
    expect(rows[0].role_name).toBe('Brygadzista')
  })

  it('projekt, pracownik albo rola innej firmy – odmowa', async () => {
    const a = await setup()
    const b = await setup()
    const ins = (worker: string, project: string, role: string | null) =>
      db.query(
        `insert into site_worker_assignments (company_id, worker_id, project_id, custom_role_id) values ($1, $2, $3, $4)`,
        [a.companyId, worker, project, role],
      )
    await expect(ins(a.worker, b.project, null)).rejects.toThrow(/Projekt nie należy do tej firmy/)
    await expect(ins(b.worker, a.project, null)).rejects.toThrow(/Pracownik nie należy do tej firmy/)
    await expect(ins(a.worker, a.project, b.role)).rejects.toThrow(/Rola nie należy do tej firmy/)
  })

  it('usunięcie roli z „Ról w firmie” zostawia opis na projekcie', async () => {
    const a = await setup()
    await db.query(
      `insert into site_worker_assignments (company_id, worker_id, project_id, role_name, custom_role_id)
       values ($1, $2, $3, 'Brygadzista', $4)`,
      [a.companyId, a.worker, a.project, a.role],
    )
    await db.query('delete from company_custom_roles where id = $1', [a.role])
    const { rows } = await db.query(
      'select role_name, custom_role_id from site_worker_assignments where worker_id = $1',
      [a.worker],
    )
    expect(rows[0]).toEqual({ role_name: 'Brygadzista', custom_role_id: null })
  })

  it('zdjęcie przypięte samo do projektu: domyślnie project_auto = false', async () => {
    const a = await setup()
    const { rows } = await db.query(
      `insert into site_work_entries (company_id, worker_id, project_id, kind) values ($1, $2, $3, 'progress')
       returning project_auto, status`,
      [a.companyId, a.worker, a.project],
    )
    expect(rows[0]).toEqual({ project_auto: false, status: 'new' })
  })
})
