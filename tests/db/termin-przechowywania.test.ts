import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// migracja 442 (audyt 17.12.2026, B-04): termin przechowywania dokumentów firmy (misk_company_legal_hold_until).
// Dokumenty podatkowe z roku Y → do 1.01.Y+7 (Ordynacja art. 70 i 86), listy płac z roku P → do 1.01.P+11
// (Kodeks pracy art. 94⁵), z KPiR, zakupami i dokumentami. Nigdy wcześniej niż wersja z migracji 415.

describe.skipIf(!DB_URL)('termin przechowywania dokumentów firmy', () => {
  let db: pg.Pool
  let c: pg.PoolClient
  beforeAll(async () => {
    db = pool(2)
    // wersja z migracji 415 (plik ROLLBACK 442) jako funkcja tymczasowa – do porównania „nigdy wcześniej”
    c = await db.connect()
    const old = readFileSync(
      path.resolve(__dirname, '../../scripts/442-termin-przechowywania-dokumentow-ROLLBACK.sql'),
      'utf8',
    )
      .replace('public.misk_company_legal_hold_until(p_company text)', 'pg_temp.hold_415(p_company text)')
      .replace(/^(REVOKE|GRANT) .*$/gm, '')
    await c.query(old)
  })
  afterAll(async () => {
    c?.release()
    await db?.end()
  })

  const hold = async (companyId: string) => {
    const { rows } = await c.query(
      'select misk_company_legal_hold_until($1)::text as now, pg_temp.hold_415($1)::text as old',
      [companyId],
    )
    return rows[0] as { now: string | null; old: string | null }
  }
  const sale = (companyId: string, issueDate: string) =>
    db.query(
      `insert into sales_invoices (company_id, net_total, vat_total, gross_total, status, kind, number, ksef_status, issue_date)
       values ($1, 100, 23, 123, 'issued', 'VAT', $2, 'not_sent', $3)`,
      [companyId, `F/${Math.random()}`, issueDate],
    )

  it('B-04: faktura z 2026 r. → do 1.01.2033 (5 lat od końca 2027, gdy minął termin płatności podatku)', async () => {
    const { companyId } = await seedCompany(db)
    await sale(companyId, '2026-12-15')
    const r = await hold(companyId)
    expect(r.now).toBe('2033-01-01')
    expect(r.now! >= '2032-12-31').toBe(true)
    expect(r.old).toBe('2032-01-01')
  })

  it('tylko KPiR (JDG bez faktur w MiSK) – termin jest, wcześniej go nie było', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into kpir_entries (company_id, entry_date, doc_number, description) values ($1, '2025-03-10', 'FZ/1', 'Zakup')",
      [companyId],
    )
    expect(await hold(companyId)).toEqual({ now: '2032-01-01', old: null })
  })

  it('tylko dokument zakupu spoza KSeF', async () => {
    const { companyId } = await seedCompany(db)
    await db.query("insert into documents (company_id, file_name, doc_date) values ($1, 'fv.pdf', '2026-05-05')", [
      companyId,
    ])
    expect((await hold(companyId)).now).toBe('2033-01-01')
  })

  it('tylko listy płac: 10 lat od końca roku ostatniej listy', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end, created_at) values ($1, 'Grudzień', '2026-12-01', '2026-12-31', '2026-12-20')",
      [companyId],
    )
    expect(await hold(companyId)).toEqual({ now: '2037-01-01', old: '2032-01-01' })
  })

  it('najpóźniejszy termin z wszystkich danych; firma bez dokumentów → brak terminu', async () => {
    const { companyId } = await seedCompany(db)
    expect(await hold(companyId)).toEqual({ now: null, old: null })
    await sale(companyId, '2027-02-01')
    await db.query(
      "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end, created_at) values ($1, 'Styczeń', '2024-01-01', '2024-01-31', '2024-02-01')",
      [companyId],
    )
    // listy płac z 2024 → 2035, faktura z 2027 → 2034
    expect((await hold(companyId)).now).toBe('2035-01-01')
  })

  it('nigdy wcześniej niż wersja z migracji 415 (te same dane)', async () => {
    const cases: [string, string][] = []
    for (const [kind, year] of [
      ['sale', 2019],
      ['sale', 2030],
      ['ksef', 2021],
      ['payroll', 2018],
      ['payroll', 2028],
      ['gl', 2023],
    ] as const) {
      const { companyId } = await seedCompany(db)
      if (kind === 'sale') await sale(companyId, `${year}-06-30`)
      if (kind === 'ksef')
        await db.query(
          "insert into ksef_imported_invoices (company_id, ksef_number, invoice_number, subject_type, issue_date) values ($1, $2, 'Z/1', 'Subject2', $3)",
          [companyId, `K-${Math.random()}`, `${year}-01-01`],
        )
      if (kind === 'payroll')
        await db.query(
          "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end, created_at) values ($1, 'L', $2, $3, $4)",
          [companyId, `${year}-01-01`, `${year}-01-31`, `${year}-02-01`],
        )
      if (kind === 'gl') {
        // zaksięgowany dowód bez zapisów (strażnik ksiąg wymaga linii) – wstawiony z wyłączonymi wyzwalaczami
        await c.query('begin')
        await c.query("set local session_replication_role = 'replica'")
        await c.query(
          "insert into gl_entries (company_id, year, journal, doc_number, doc_date, booking_date, description, status, entry_no) values ($1, $2, 'PK', 'x', $3, $3, 'x', 'posted', 1)",
          [companyId, year, `${year}-05-05`],
        )
        await c.query('commit')
      }
      const r = await hold(companyId)
      expect(r.old, `${kind} ${year}`).not.toBeNull()
      cases.push([r.now!, r.old!])
    }
    for (const [now, old] of cases) expect(now > old).toBe(true)
  })
})
