import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Ryczałt od 2027 r. (migracja 403): przedmiot umowy, ręczna data przychodu i dziennik decyzji księgowej.

describe.skipIf(!DB_URL)('ryczałt – przedmiot umowy i decyzje księgowej', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const decide = (companyId: string, decision: string, justification: string | null) =>
    db.query(
      `insert into accounting_decisions (company_id, area, year, proposal_key, fingerprint, proposal, decision, justification, decided_by)
       values ($1, 'ryczalt', 2027, 'jednoczesne:business:2027-06-10', 'a:1|b:2', '{"proposal":"x"}', $2, $3, 'u-test') returning id`,
      [companyId, decision, justification],
    )

  it('przedmiot umowy i data przychodu w zapisie, przedmiot domyślny w ustawieniach', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into kpir_overrides (company_id, source_key, ryczalt_subject, ryczalt_revenue_date) values ($1, 'sale:a', 'TRADEMARK', '2027-06-30')",
      [companyId],
    )
    await expect(
      db.query("insert into kpir_overrides (company_id, source_key, ryczalt_subject) values ($1, 'sale:b', 'NAJEM')", [
        companyId,
      ]),
    ).rejects.toThrow(/ryczalt_subject_check/)
    await db.query(
      "insert into pit_settings (company_id, year, ryczalt_default_subject) values ($1, 2027, 'REAL_ESTATE')",
      [companyId],
    )
    await expect(
      db.query("insert into pit_settings (company_id, year, ryczalt_default_subject) values ($1, 2028, 'xx')", [
        companyId,
      ]),
    ).rejects.toThrow(/ryczalt_default_subject_check/)
  })

  it('decyzja inna niż „Zatwierdź” wymaga uzasadnienia; nieznana decyzja odrzucona', async () => {
    const { companyId } = await seedCompany(db)
    await decide(companyId, 'zatwierdz', null)
    await decide(companyId, 'popraw', 'wyciąg: najpierw wpłata od powiązanego')
    await expect(decide(companyId, 'odrzuc', '')).rejects.toThrow(/justification_check/)
    await expect(decide(companyId, 'akceptuj', 'x x x x x')).rejects.toThrow(/decision_check/)
  })

  it('dziennik decyzji: wpisów nie da się zmienić ani usunąć', async () => {
    const { companyId } = await seedCompany(db)
    const { rows } = await decide(companyId, 'konsultacja', 'zapytać doradcę podatkowego')
    await expect(
      db.query("update accounting_decisions set decision = 'zatwierdz' where id = $1", [rows[0].id]),
    ).rejects.toThrow(/tylko dopisywać/)
    await expect(db.query('delete from accounting_decisions where id = $1', [rows[0].id])).rejects.toThrow(
      /tylko dopisywać/,
    )
  })

  it('tabela decyzji niedostępna dla anon i authenticated (RLS, tylko serwer)', async () => {
    const r = await db.query("select relrowsecurity from pg_class where relname = 'accounting_decisions'")
    expect(r.rows[0].relrowsecurity).toBe(true)
    const g = await db.query(
      "select count(*)::int as n from information_schema.role_table_grants where table_name = 'accounting_decisions' and grantee in ('anon', 'authenticated')",
    )
    expect(g.rows[0].n).toBe(0)
  })
})
