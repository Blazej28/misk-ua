import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Silnik uczenia, etap A (migracja 404): rejestr decyzji we wszystkich obszarach, korekty jako nowe wpisy,
// późniejsze ustalenia (błąd po zatwierdzeniu, niezależna kontrola) – wszystko tylko dopisywane.
describe.skipIf(!DB_URL)('rejestr decyzji księgowych – korekty i ustalenia', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const ins = (companyId: string, area: string, extra: Record<string, unknown> = {}) => {
    const cols = ['company_id', 'area', 'year', 'proposal_key', 'fingerprint', 'proposal', 'decision', 'decided_by']
    const vals: unknown[] = [companyId, area, 2027, 'k1', 'f1', '{}', 'zatwierdz', 'u-test']
    for (const [k, v] of Object.entries(extra)) {
      const i = cols.indexOf(k)
      if (i >= 0) vals[i] = v
      else {
        cols.push(k)
        vals.push(v)
      }
    }
    const ph = vals.map((_, i) => '$' + (i + 1)).join(', ')
    return db.query(
      'insert into accounting_decisions (' + cols.join(', ') + ') values (' + ph + ') returning id, case_id',
      vals,
    )
  }

  it('wszystkie obszary przyjęte, nieznany odrzucony; identyfikator przypadku uzupełnia się sam', async () => {
    const { companyId } = await seedCompany(db)
    for (const a of ['vat', 'cit', 'kadry_place', 'srodki_trwale', 'ksef', 'waluty', 'miedzynarodowe', 'terminy']) {
      const { rows } = await ins(companyId, a, { proposal_key: 'k-' + a })
      expect(rows[0].case_id).toBe(a + ':2027:k-' + a)
    }
    await expect(ins(companyId, 'akcyza')).rejects.toThrow(/area_check/)
    await expect(ins(companyId, 'vat', { scope: 'globalna' })).rejects.toThrow(/scope_check/)
    await expect(ins(companyId, 'vat', { ai_confidence: 1.5 })).rejects.toThrow(/confidence_check/)
  })

  it('korekta = nowy wpis; poprzedni zostaje, widok pokazuje tylko obowiązującą; bez rozgałęzień', async () => {
    const { companyId } = await seedCompany(db)
    const a = (await ins(companyId, 'vat')).rows[0].id
    const b = (await ins(companyId, 'vat', { decision: 'popraw', justification: 'stawka 23%', supersedes_id: a }))
      .rows[0].id
    const cur = await db.query('select id from accounting_decisions_current where company_id = $1', [companyId])
    expect(cur.rows.map(r => r.id)).toEqual([b])
    const all = await db.query('select count(*)::int n from accounting_decisions where company_id = $1', [companyId])
    expect(all.rows[0].n).toBe(2)
    await expect(
      ins(companyId, 'vat', { decision: 'odrzuc', justification: 'druga korekta tej samej', supersedes_id: a }),
    ).rejects.toThrow(/supersedes_uidx/)
    // korekta innego przypadku albo innej firmy – odrzucona
    await expect(
      ins(companyId, 'vat', {
        proposal_key: 'k2',
        decision: 'odrzuc',
        justification: 'inny przypadek',
        supersedes_id: b,
      }),
    ).rejects.toThrow(/tego samego przypadku/)
    const other = await seedCompany(db)
    await expect(
      ins(other.companyId, 'vat', { decision: 'odrzuc', justification: 'cudza decyzja', supersedes_id: b }),
    ).rejects.toThrow(/tego samego przypadku/)
  })

  it('ustalenia po decyzji: tylko dla decyzji tej firmy, nie do zmiany ani usunięcia', async () => {
    const { companyId } = await seedCompany(db)
    const other = await seedCompany(db)
    const d = (await ins(companyId, 'ryczalt')).rows[0].id
    const add = (co: string, kind = 'blad_po_zatwierdzeniu', source = 'ksiegowa') =>
      db.query(
        "insert into accounting_decision_outcomes (decision_id, company_id, kind, source, description, recorded_by) values ($1, $2, $3, $4, 'wyciąg pokazał inną kolejność', 'u-test') returning id",
        [d, co, kind, source],
      )
    const { rows } = await add(companyId)
    await add(companyId, 'potwierdzona', 'kontrola_urzedu')
    await expect(add(other.companyId)).rejects.toThrow(/nie należy do tej firmy/)
    await expect(add(companyId, 'ok')).rejects.toThrow(/kind_check/)
    await expect(
      db.query("update accounting_decision_outcomes set description = 'xxxxx' where id = $1", [rows[0].id]),
    ).rejects.toThrow(/tylko dopisywać/)
    await expect(db.query('delete from accounting_decision_outcomes where id = $1', [rows[0].id])).rejects.toThrow(
      /tylko dopisywać/,
    )
    const g = await db.query(
      "select count(*)::int as n from information_schema.role_table_grants where table_name in ('accounting_decision_outcomes', 'accounting_decisions_current') and grantee in ('anon', 'authenticated')",
    )
    expect(g.rows[0].n).toBe(0)
  })
})
