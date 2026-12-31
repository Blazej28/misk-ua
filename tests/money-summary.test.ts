import { describe, expect, it } from 'vitest'
import { summarizeMoney } from '@/lib/bank/money-summary'

const acc = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `R ${id}`,
  bank_name: null,
  currency: 'UAH',
  kind: 'main',
  status: 'active',
  ...extra,
})

describe('Pieniądze na rachunkach', () => {
  it('saldo z banku ma pierwszeństwo, potem suma operacji; najnowsze saldo z banku', () => {
    const s = summarizeMoney(
      [acc('a'), acc('b', { kind: 'additional' })],
      [
        { bank_account_id: 'a', balance_amount: 100, balance_at: '2026-12-10T08:00:00Z' },
        { bank_account_id: 'a', balance_amount: '250.50', balance_at: '2026-12-16T08:00:00Z' },
      ],
      [
        { bank_account_id: 'a', total: 999, after_opening: 999, tx_count: 5, last_date: '2026-12-15' },
        { bank_account_id: 'b', total: '-20.25', after_opening: '-20.25', tx_count: '3', last_date: '2026-12-14' },
      ],
    )
    expect(s.accounts.map(a => [a.id, a.source, a.amount])).toEqual([
      ['a', 'bank', 250.5],
      ['b', 'misk', -20.25],
    ])
    expect(s.totalPln).toBe(230.25)
    expect(s.oldest).toBe('2026-12-14')
  })

  it('saldo otwarcia + operacje po jego dniu', () => {
    const s = summarizeMoney(
      [acc('a', { opening_balance: '1000', opening_balance_date: '2026-01-31' })],
      [],
      [{ bank_account_id: 'a', total: 5000, after_opening: 200, tx_count: 10, last_date: '2026-12-01' }],
    )
    expect(s.totalPln).toBe(1200)
  })

  it('VAT bez salda z banku, rachunek bez operacji i odrzucony nie wchodzą do sumy', () => {
    const s = summarizeMoney(
      [acc('v', { kind: 'vat' }), acc('e'), acc('r', { status: 'rejected' })],
      [],
      [{ bank_account_id: 'v', total: 300, after_opening: 300, tx_count: 2, last_date: '2026-12-01' }],
    )
    expect(s.accounts).toHaveLength(2)
    expect(s.withoutBalance).toBe(2)
    expect(s.totalPln).toBe(0)
  })

  it('waluty obce osobno, bez przeliczania', () => {
    const s = summarizeMoney(
      [acc('p'), acc('e', { currency: 'EUR' })],
      [{ bank_account_id: 'e', balance_amount: 50, balance_at: '2026-12-16' }],
      [{ bank_account_id: 'p', total: 10, after_opening: 10, tx_count: 1, last_date: '2026-12-16' }],
    )
    expect(s.totalPln).toBe(10)
    expect(s.foreign).toEqual([{ currency: 'EUR', amount: 50 }])
  })
})
