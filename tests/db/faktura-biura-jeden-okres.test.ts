import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 494: druga faktura biura za ten sam miesiąc klienta nie wejdzie także przy równoczesnym zapisie.

describe.skipIf(!DB_URL)('jedna faktura biura za okres', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(20)
  })
  afterAll(() => db?.end())

  type Over = { months?: string; kind?: string; status?: string; recurring?: string; run?: string; separate?: boolean }
  const add = (company: string, o: Over = {}) =>
    db.query<{ id: string }>(
      `insert into sales_invoices (company_id, status, kind, service_client_id, service_months, recurring_id, recurring_run_date, service_separate)
       values ($1, $2, $3, 'KLIENT', $4, $5, $6, $7) returning id`,
      [
        company,
        o.status ?? 'draft',
        o.kind ?? 'VAT',
        o.months ?? '{2026-11}',
        o.recurring ?? null,
        o.run ?? null,
        o.separate ?? false,
      ],
    )
  const schedule = async (company: string, frequency = 'monthly') =>
    (
      await db.query<{ id: string }>(
        "insert into recurring_invoices (company_id, name, next_run, frequency) values ($1, 'Usługi', '2026-12-01', $2) returning id",
        [company, frequency],
      )
    ).rows[0].id
  const taken = { code: '23P01', message: expect.stringContaining('service_period_taken') }

  it('ręczna i cykliczna naraz (20 prób) → jedna faktura', async () => {
    const { companyId } = await seedCompany(db)
    const recurring = await schedule(companyId)
    const r = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => add(companyId, i % 2 ? {} : { recurring, run: '2026-12-01' })),
    )
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    const { rows } = await db.query('select count(*)::int as n from sales_invoices where company_id = $1', [companyId])
    expect(rows[0].n).toBe(1)
  })

  it('faktura kwartalna zajmuje każdy swój miesiąc', async () => {
    const { companyId } = await seedCompany(db)
    await add(companyId, { months: '{2026-10,2026-11,2026-12}' })
    await expect(add(companyId, { months: '{2026-12}' })).rejects.toMatchObject(taken)
    await add(companyId, { months: '{2027-01}' })
  })

  it('nie blokuje: osobna usługa, korekta, po anulowaniu, inne biuro', async () => {
    const { companyId } = await seedCompany(db)
    const { rows } = await add(companyId)
    await add(companyId, { separate: true })
    await add(companyId, { kind: 'KOR' })
    await add((await seedCompany(db)).companyId)
    await db.query("update sales_invoices set status = 'cancelled' where company_id = $1 and kind = 'VAT'", [companyId])
    await add(companyId)
    expect(rows).toHaveLength(1)
  })

  it('harmonogramy: dwa różne i tygodniowy mogą mieć ten sam miesiąc, cofnięty miesięczny nie', async () => {
    const { companyId } = await seedCompany(db)
    const [a, b] = [await schedule(companyId), await schedule(companyId)]
    await add(companyId, { recurring: a, run: '2026-12-01' })
    await add(companyId, { recurring: b, run: '2026-12-01' })
    await expect(add(companyId, { recurring: a, run: '2026-12-02' })).rejects.toMatchObject(taken)
    const other = (await seedCompany(db)).companyId
    const weekly = await schedule(other, 'weekly')
    await add(other, { recurring: weekly, run: '2026-11-07' })
    await add(other, { recurring: weekly, run: '2026-11-14' })
  })
})
