import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Migracja 498: powtórzone żądanie nie zapisuje się drugi raz (klucz próby, blokada kasy, harmonogram, zaproszenie).

describe.skipIf(!DB_URL)('klucze powtórzeń', () => {
  let db: pg.Pool
  let co: string
  beforeAll(async () => {
    db = pool(20)
    co = (await seedCompany(db)).companyId
  })
  afterAll(() => db?.end())

  const one = async (sql: string, args: unknown[]) => (await db.query(sql, args)).rows[0]
  const invoice = async (gross: number, kind = 'VAT') =>
    (
      await one(
        `insert into sales_invoices (company_id, number, kind, status, issue_date, gross_total)
         values ($1, $2, $3, 'issued', '2026-12-01', $4) returning id`,
        [co, `FV/${randomUUID().slice(0, 8)}`, kind, gross],
      )
    ).id as string
  const pay = (id: string, amount: number, key: string | null, confirm = false) =>
    one(`select misk_add_manual_payment('app', $1, $2, 'UAH', $3, $4) as added`, [
      id,
      co,
      JSON.stringify({ amount, payment_date: '2026-12-10', method: 'transfer', kind: 'payment', request_key: key }),
      confirm,
    ])
  const paid = async (id: string) =>
    one(
      `select count(p.id)::int as n, coalesce(sum(p.amount), 0)::float8 as total from sales_invoice_payments p where invoice_id = $1`,
      [id],
    )

  it('20 równoległych wpłat z jednym kluczem daje jedną wpłatę', async () => {
    const id = await invoice(100)
    const key = randomUUID()
    const r = await Promise.all(Array.from({ length: 20 }, () => pay(id, 100, key)))
    expect(r.filter(x => x.added)).toHaveLength(1)
    expect(await paid(id)).toEqual({ n: 1, total: 100 })
  })

  it('wpłata ponad resztę do zapłaty wymaga potwierdzenia, także przy zapisach naraz', async () => {
    const id = await invoice(100)
    const r = await Promise.allSettled(Array.from({ length: 10 }, () => pay(id, 100, randomUUID())))
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    await expect(pay(id, 1, null)).rejects.toMatchObject({ code: 'MSK01' })
    await pay(id, 1, null, true)
    expect(await paid(id)).toEqual({ n: 2, total: 101 })
  })

  it('pro forma i korekta na minus przyjmują wpłaty jak dotąd', async () => {
    const pro = await invoice(100, 'PRO')
    await pay(pro, 150, null)
    const kor = await invoice(-50, 'KOR')
    await pay(kor, -50, null)
    expect((await paid(pro)).total).toBe(150)
    expect((await paid(kor)).total).toBe(-50)
  })

  it('stan kasy: korekta policzona ze starego stanu nie zapisuje się', async () => {
    const version = (await one('select misk_cash_version($1) as v', [co])).v
    const count = () =>
      one(`select misk_cash_count($1, $2, 'in', '2026-12-10', 500, null, null, null) as id`, [co, version])
    const r = await Promise.all(Array.from({ length: 10 }, count))
    expect(r.filter(x => x.id)).toHaveLength(1)
  })

  it('ten sam aktywny harmonogram zakłada się raz, inny termin jest osobnym harmonogramem', async () => {
    const tpl = await invoice(100)
    const add = (next: string) =>
      db.query(
        `insert into recurring_invoices (company_id, template_invoice_id, name, next_run) values ($1, $2, 'Abonament', $3)`,
        [co, tpl, next],
      )
    const r = await Promise.allSettled(Array.from({ length: 5 }, () => add('2027-01-10')))
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    await add('2027-01-20')
    await db.query('update recurring_invoices set active = false where company_id = $1', [co])
    await add('2027-01-10')
  })

  it('jedno oczekujące zaproszenie na adres w firmie', async () => {
    const add = (email: string) =>
      db.query(
        `insert into company_invitations (company_id, kind, email, role, token) values ($1, 'invite', $2, 'viewer', $3)`,
        [co, email, randomUUID()],
      )
    await add('osoba@example.test')
    await expect(add('Osoba@example.test')).rejects.toMatchObject({ code: '23505' })
    await db.query(`update company_invitations set status = 'revoked' where company_id = $1`, [co])
    await add('osoba@example.test')
  })
})
