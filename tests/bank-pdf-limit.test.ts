import { describe, expect, it } from 'vitest'
import { HISTORY_MAX_TX, PDF_MAX_TX, sanitizeTx } from '@/lib/bank/pdf'

const row = (i: number) => ({
  booking_date: '2024-01-02',
  amount: -(i + 1),
  currency: 'PLN',
  counterparty_name: null,
  counterparty_account: null,
  title: `op ${i}`,
  bank_ref: null,
})

describe('limit operacji z PDF', () => {
  it('historia rachunku PKO wczytuje więcej niż 1000 operacji (wcześniej starsze były ucinane)', () => {
    const list = Array.from({ length: 2500 }, (_, i) => row(i))
    const r = sanitizeTx(list, HISTORY_MAX_TX)
    expect(r.transactions).toHaveLength(2500)
    expect(r.overLimit).toBe(0)
    expect(r.skipped).toBe(0)
  })
  it('ponad limit nie jest liczone jako „wiersze bez daty”, tylko osobno', () => {
    const list = Array.from({ length: PDF_MAX_TX + 5 }, (_, i) => row(i))
    const r = sanitizeTx(list)
    expect(r.transactions).toHaveLength(PDF_MAX_TX)
    expect(r.skipped).toBe(0)
    expect(r.overLimit).toBe(5)
  })
})
