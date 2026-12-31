import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// UA: migracja 285, w PL 442 (audyt 17.12.2026, B-04): termin przechowywania dokumentów firmy (misk_company_legal_hold_until).
// Dokumenty podatkowe z roku Y → do 1.01.Y+7 (Ordynacja art. 70 i 86), listy płac z roku P → do 1.01.P+11
// (Kodeks pracy art. 94⁵), z KPiR, zakupami i dokumentami.

describe.skipIf(!DB_URL)('termin przechowywania dokumentów firmy', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const hold = async (companyId: string) => {
    const { rows } = await db.query('select misk_company_legal_hold_until($1)::text as now', [companyId])
    return rows[0] as { now: string | null }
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
  })

  it('tylko KPiR (JDG bez faktur w MiSK) – termin jest', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into kpir_entries (company_id, entry_date, doc_number, description) values ($1, '2025-03-10', 'FZ/1', 'Zakup')",
      [companyId],
    )
    expect(await hold(companyId)).toEqual({ now: '2032-01-01' })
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
    expect(await hold(companyId)).toEqual({ now: '2037-01-01' })
  })

  it('najpóźniejszy termin z wszystkich danych; firma bez dokumentów → brak terminu', async () => {
    const { companyId } = await seedCompany(db)
    expect(await hold(companyId)).toEqual({ now: null })
    await sale(companyId, '2027-02-01')
    await db.query(
      "insert into payroll_lists (company_id, name, pay_period_start, pay_period_end, created_at) values ($1, 'Styczeń', '2024-01-01', '2024-01-31', '2024-02-01')",
      [companyId],
    )
    // listy płac z 2024 → 2035, faktura z 2027 → 2034
    expect((await hold(companyId)).now).toBe('2035-01-01')
  })
})
