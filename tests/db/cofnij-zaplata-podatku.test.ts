import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// „Cofnij” po przypisaniu przelewu do podatku (migracja 525, audyt SEC-13): zapłata, przelew i zobowiązanie razem.

describe.skipIf(!DB_URL)('„Cofnij” – zapłata podatku', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const as = async (userId: string, op: string, run: (c: pg.PoolClient) => Promise<unknown>) => {
    const c = await db.connect()
    try {
      await c.query('begin')
      await c.query("select set_config('request.headers', $1, true)", [
        JSON.stringify({ 'x-misk-user': userId, 'x-misk-op': op }),
      ])
      await run(c)
      await c.query('commit')
    } catch (e) {
      await c.query('rollback')
      throw e
    } finally {
      c.release()
    }
  }
  const undo = async (companyId: string, userId: string, op: string) =>
    (await db.query('select misk_undo_ops(array[$1::text], $2, $3) as n', [op, userId, companyId])).rows[0].n
  const seed = async (companyId: string) => {
    const ob = async (type: string) =>
      (
        await db.query(
          `insert into tax_obligations (company_id, month, tax_type, amount, due_date, status)
           values ($1, '2026-11', $2, 500, '2026-12-25', 'pending') returning id`,
          [companyId, type],
        )
      ).rows[0].id as string
    const tx = (
      await db.query(
        `insert into bank_transactions (company_id, booking_date, amount, title, status, dedupe_key)
         values ($1, '2026-12-20', -500, 'VAT', 'new', $1) returning id`,
        [companyId],
      )
    ).rows[0].id as string
    return { vat: await ob('VAT'), pit: await ob('PIT'), tx }
  }
  /** To samo, co lib/tax/payments.ts linkPayment. */
  const link = async (c: pg.PoolClient, companyId: string, tx: string, to: string, from?: string) => {
    await c.query('delete from tax_obligation_payments where bank_transaction_id = $1', [tx])
    await c.query(
      `insert into tax_obligation_payments (company_id, obligation_id, bank_transaction_id, amount, payment_date, source)
       values ($1, $2, $3, 500, '2026-12-20', 'manual')`,
      [companyId, to, tx],
    )
    await c.query("update bank_transactions set matched_amount = 500, status = 'matched' where id = $1", [tx])
    await c.query("update tax_obligations set paid_amount = 500, status = 'paid' where id = $1", [to])
    if (from) await c.query("update tax_obligations set paid_amount = 0, status = 'pending' where id = $1", [from])
  }
  const state = async (companyId: string, tx: string) => ({
    payments: (
      await db.query('select obligation_id from tax_obligation_payments where company_id = $1', [companyId])
    ).rows.map(r => r.obligation_id),
    tx: (await db.query('select status, matched_amount::float as m from bank_transactions where id = $1', [tx]))
      .rows[0],
    paid: (
      await db.query("select id from tax_obligations where company_id = $1 and status = 'paid'", [companyId])
    ).rows.map(r => r.id),
  })

  it('przypisanie → „Cofnij”: nie zostaje ukryta zapłata, a przelew można przypisać ponownie', async () => {
    const { companyId, userId } = await seedCompany(db)
    const { vat, tx } = await seed(companyId)
    await as(userId, 'op-przypisz', c => link(c, companyId, tx, vat))
    expect((await state(companyId, tx)).payments).toEqual([vat])
    expect(await undo(companyId, userId, 'op-przypisz')).toBe(3)
    expect(await state(companyId, tx)).toEqual({ payments: [], tx: { status: 'new', m: 0 }, paid: [] })
    await as(userId, 'op-ponownie', c => link(c, companyId, tx, vat))
    expect((await state(companyId, tx)).paid).toEqual([vat])
  })

  it('przepięcie na inny podatek → „Cofnij” przywraca poprzednie przypisanie', async () => {
    const { companyId, userId } = await seedCompany(db)
    const { vat, pit, tx } = await seed(companyId)
    await as(userId, 'op-1', c => link(c, companyId, tx, vat))
    await as(userId, 'op-2', c => link(c, companyId, tx, pit, vat))
    await undo(companyId, userId, 'op-2')
    expect(await state(companyId, tx)).toEqual({ payments: [vat], tx: { status: 'matched', m: 500 }, paid: [vat] })
  })

  it('usunięcie zobowiązania z zapłatą → „Cofnij” odtwarza oba wiersze', async () => {
    const { companyId, userId } = await seedCompany(db)
    const { vat, tx } = await seed(companyId)
    await as(userId, 'op-a', c => link(c, companyId, tx, vat))
    await as(userId, 'op-b', c => c.query('delete from tax_obligations where id = $1', [vat]))
    expect((await state(companyId, tx)).payments).toEqual([])
    await undo(companyId, userId, 'op-b')
    expect((await state(companyId, tx)).payments).toEqual([vat])
  })
})
