/** Wypłaty z PayU i sklepów łączone z wyciągiem: bez nadpisania cudzego rozliczenia i bez połowicznego zapisu. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { linkPayuPayouts } from '@/lib/payu/server'
import { linkPayoutsToBank } from '@/lib/ecommerce/server'

const cases = [
  { name: 'PayU', table: 'payu_transactions', provider: 'payu', sender: 'PayU SA', run: linkPayuPayouts },
  {
    name: 'sklep',
    table: 'shop_settlement_ops',
    provider: 'rozetka',
    sender: 'ROZETKA PAY',
    run: linkPayoutsToBank,
  },
]

describe.each(cases)('$name', ({ table, provider, sender, run }) => {
  const bank = () => db.rows('bank_transactions')[0]
  const payout = () => db.rows(table)[0]
  beforeEach(() => {
    db = new ChaosDb()
    const day = '2026-12-10'
    db.rows(table).push({
      id: 'W',
      company_id: 'F',
      kind: 'payout',
      provider,
      op_date: day,
      amount: -100,
      currency: 'UAH',
      bank_transaction_id: null,
    })
    db.rows('bank_transactions').push({
      id: 'B',
      company_id: 'F',
      booking_date: day,
      amount: 100,
      currency: 'UAH',
      counterparty_name: sender,
      title: 'wypłata',
      status: 'new',
      matched_amount: 0,
    })
  })

  /** Zdarzenie tuż przed zapisem w tabeli (inne okno albo błąd bazy). */
  const before = (target: string, act: () => string | void) => {
    const from = db.from.bind(db)
    vi.spyOn(db, 'from').mockImplementation(((t: string) => {
      const q = from(t)
      if (t !== target) return q
      const update = q.update.bind(q)
      q.update = ((v: never) => {
        const message = act()
        if (!message) return update(v)
        const failed: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok({ error: { message } }) }
        failed.eq = () => failed
        return failed
      }) as never
      return q
    }) as never)
  }

  it('łączy wypłatę z operacją', async () => {
    expect([...(await run('F'))]).toEqual(['B'])
    expect(bank()).toMatchObject({ status: 'matched', matched_amount: 100 })
    expect(payout().bank_transaction_id).toBe('B')
  })

  it('operacja rozliczona w międzyczasie z fakturą: wypłata zostaje wolna', async () => {
    before('bank_transactions', () => {
      Object.assign(bank(), { status: 'matched', matched_amount: 100 })
    })
    expect((await run('F')).size).toBe(0)
    expect(payout().bank_transaction_id).toBeNull()
  })

  it('błąd przy zapisie wypłaty: operacja wraca do nierozliczonych', async () => {
    before(table, () => 'timeout')
    expect((await run('F')).size).toBe(0)
    expect(bank()).toMatchObject({ status: 'new', matched_amount: 0 })
  })
})
