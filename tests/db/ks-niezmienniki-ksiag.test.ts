import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

/**
 * Audyt FISCAL & LEGAL GUARDIAN 360, domena KS (16.12.2026): niezmienniki ksiąg na poziomie bazy,
 * dane syntetyczne. UoR art. 23 (zapis trwały, korekta tylko dowodem), art. 24 (księgi sprawdzalne),
 * art. 5 ust. 1 (BO = BZ). Przejście 2026 → 2027: korekta 2026 po zamknięciu roku zablokowana,
 * storno zostawia oba dowody i ślad w gl_audit_log.
 */
describe.skipIf(!DB_URL)('KS: niezmienniki ksiąg w bazie', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  async function newEntry(
    companyId: string,
    date: string,
    lines: [string, 'Wn' | 'Ma', number][],
    opts: { journal?: string; doc?: string; year?: number; reversalOf?: string } = {},
  ) {
    const { rows } = await db.query(
      `insert into gl_entries (company_id, year, journal, doc_number, doc_date, booking_date, description, status, reversal_of)
       values ($1, $2, $3, $4, $5, $5, 'test', 'buffer', $6) returning id`,
      [
        companyId,
        opts.year ?? Number(date.slice(0, 4)),
        opts.journal ?? 'PK',
        opts.doc ?? 'PK/1',
        date,
        opts.reversalOf ?? null,
      ],
    )
    const id = rows[0].id as string
    for (const [acc, side, amount] of lines)
      await db.query(
        'insert into gl_lines (company_id, entry_id, account_number, side, amount) values ($1, $2, $3, $4, $5)',
        [companyId, id, acc, side, amount],
      )
    return id
  }
  const post = (id: string) => db.query("update gl_entries set status = 'posted' where id = $1", [id])

  it('dowód niezbilansowany albo bez zapisów nie zostaje zaksięgowany', async () => {
    const { companyId } = await seedCompany(db)
    const bad = await newEntry(companyId, '2026-06-10', [
      ['402', 'Wn', 100],
      ['202', 'Ma', 99.99],
    ])
    await expect(post(bad)).rejects.toThrow(/nie bilansuje/)
    const empty = await newEntry(companyId, '2026-06-10', [])
    await expect(post(empty)).rejects.toThrow(/bez zapisów/)
    const ok = await newEntry(companyId, '2026-06-10', [
      ['402', 'Wn', 100],
      ['202', 'Ma', 100],
    ])
    await post(ok)
  })

  it('zaksięgowany dowód: bez UPDATE/DELETE; korekta stornem zachowuje oryginał i ślad w gl_audit_log', async () => {
    const { companyId } = await seedCompany(db)
    const id = await newEntry(companyId, '2026-11-05', [
      ['402', 'Wn', 400],
      ['202', 'Ma', 400],
    ])
    await post(id)
    await expect(db.query("update gl_entries set description = 'zmiana' where id = $1", [id])).rejects.toThrow(
      /nie można zmienić/,
    )
    await expect(db.query('update gl_lines set amount = 1 where entry_id = $1', [id])).rejects.toThrow(
      /nie można zmienić/,
    )
    await expect(db.query('delete from gl_entries where id = $1', [id])).rejects.toThrow(/nie można usunąć/)
    // storno czerwone (kwoty ujemne) albo odwrotne – tu odwrotne; potem dowód poprawny
    const st = await newEntry(
      companyId,
      '2026-11-20',
      [
        ['202', 'Wn', 400],
        ['402', 'Ma', 400],
      ],
      { doc: 'ST/1', reversalOf: id },
    )
    await post(st)
    const fix = await newEntry(
      companyId,
      '2026-11-20',
      [
        ['402', 'Wn', 410],
        ['202', 'Ma', 410],
      ],
      { doc: 'PK/2' },
    )
    await post(fix)
    const { rows } = await db.query(
      `select account_number, sum(case when side = 'Wn' then amount else -amount end)::numeric as s
       from gl_lines where company_id = $1 group by 1 order by 1`,
      [companyId],
    )
    expect(rows.map(r => `${r.account_number}:${Number(r.s)}`)).toEqual(['202:-410', '402:410'])
    const { rows: n } = await db.query(
      "select count(*)::int as n from gl_entries where company_id = $1 and status = 'posted'",
      [companyId],
    )
    expect(n[0].n).toBe(3)
    const { rows: log } = await db.query(
      "select count(*)::int as n from gl_audit_log where company_id = $1 and table_name = 'gl_entries'",
      [companyId],
    )
    expect(log[0].n).toBeGreaterThanOrEqual(6) // 3 × INSERT + 3 × UPDATE (księgowanie)
    await expect(db.query('delete from gl_audit_log where company_id = $1', [companyId])).rejects.toThrow()
  })

  it('zamknięty miesiąc 2026-12: brak zapisu; ponowne otwarcie bez powodu zablokowane', async () => {
    const { companyId } = await seedCompany(db)
    await db.query("insert into gl_periods (company_id, period, status) values ($1, '2026-12', 'closed')", [companyId])
    await expect(
      newEntry(companyId, '2026-12-31', [
        ['402', 'Wn', 1],
        ['202', 'Ma', 1],
      ]),
    ).rejects.toThrow(/zamknięty/)
    await expect(
      db.query("update gl_periods set status = 'open' where company_id = $1 and period = '2026-12'", [companyId]),
    ).rejects.toThrow()
    // styczeń 2027 dalej otwarty – dokument z grudnia 2026 księgowany w 2027 z datą 2027
    const jan = await newEntry(companyId, '2027-01-05', [
      ['402', 'Wn', 1],
      ['202', 'Ma', 1],
    ])
    await post(jan)
  })

  it('rok 2026 zamknięty po BO 2027: BO 2027 można zaksięgować, korekty z datą 2026 – nie', async () => {
    const { companyId } = await seedCompany(db)
    await db.query(
      "insert into gl_fiscal_years (company_id, year, start_date, end_date, status) values ($1, 2026, '2026-01-01', '2026-12-31', 'closed')",
      [companyId],
    )
    const bo = await newEntry(
      companyId,
      '2027-01-01',
      [
        ['130', 'Wn', 1600],
        ['800', 'Ma', 1100],
        ['820', 'Ma', 500],
      ],
      { journal: 'BO', doc: 'BO/2027' },
    )
    await post(bo)
    await expect(
      newEntry(companyId, '2026-12-20', [
        ['402', 'Wn', 50],
        ['202', 'Ma', 50],
      ]),
    ).rejects.toThrow(/Rok 2026 jest zamknięty/)
  })
})
