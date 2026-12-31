import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// migracja 517: usługi projektu informatycznego. Jeden koszt na usługę i miesiąc, klucze giną razem z usługą,
// a tabel (w tym zaszyfrowanych kluczy) nie da się czytać kluczem użytkownika ani publicznym.
describe.skipIf(!DB_URL)('projekty informatyczne', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const setup = async () => {
    const { companyId } = await seedCompany(db)
    const one = async (sql: string, args: unknown[]) => (await db.query<{ id: string }>(sql, args)).rows[0].id
    const project = await one(
      "insert into projects (company_id, name, kind) values ($1, 'Aplikacja', 'it') returning id",
      [companyId],
    )
    const service = await one(
      "insert into project_services (company_id, project_id, provider, name) values ($1, $2, 'aws', 'Serwer') returning id",
      [companyId, project],
    )
    return { companyId, project, service }
  }

  it('drugi koszt tego samego miesiąca i dzień inny niż pierwszy – odmowa', async () => {
    const a = await setup()
    const add = (month: string) =>
      db.query('insert into project_service_costs (company_id, service_id, month, amount) values ($1, $2, $3, 5)', [
        a.companyId,
        a.service,
        month,
      ])
    await add('2026-12-01')
    await expect(add('2026-12-01')).rejects.toThrow(/uq_project_service_costs_month/)
    await expect(add('2026-11-15')).rejects.toThrow(/check/)
  })

  it('usunięcie projektu usuwa usługi, koszty i klucze', async () => {
    const a = await setup()
    await db.query(
      "insert into project_service_secrets (company_id, service_id, label, value_enc) values ($1, $2, 'API', 'v1.x')",
      [a.companyId, a.service],
    )
    await db.query('delete from projects where id = $1', [a.project])
    const { rows } = await db.query('select 1 from project_service_secrets where service_id = $1', [a.service])
    expect(rows).toHaveLength(0)
  })

  it('518: jedna faktura przy wielu usługach, ta sama para tylko raz; usunięcie faktury usuwa powiązanie', async () => {
    const a = await setup()
    const invoice = (
      await db.query<{ id: string }>(
        "insert into ksef_imported_invoices (company_id, ksef_number, invoice_number, subject_type) values ($1, 'T-' || gen_random_uuid(), 'FV 1', 'Subject2') returning id",
        [a.companyId],
      )
    ).rows[0].id
    const link = () =>
      db.query(
        "insert into project_service_invoices (service_id, month, invoice_id, company_id) values ($1, '2026-12-01', $2, $3)",
        [a.service, invoice, a.companyId],
      )
    await link()
    await expect(link()).rejects.toThrow(/duplicate key/)
    await db.query('delete from ksef_imported_invoices where id = $1', [invoice])
    const { rows } = await db.query('select 1 from project_service_invoices where service_id = $1', [a.service])
    expect(rows).toHaveLength(0)
  })

  it('anon i authenticated nie mają dostępu do żadnej z tabel', async () => {
    const { rows } = await db.query(
      `select t, r from unnest(array['project_services','project_service_costs','project_service_secrets','project_service_invoices']) t,
              unnest(array['anon','authenticated']) r
       where has_table_privilege(r, 'public.' || t, 'select, insert, update, delete')`,
    )
    expect(rows).toEqual([])
  })
})
