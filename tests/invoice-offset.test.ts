import { describe, expect, it } from 'vitest'
import {
  isOffsetPayment,
  offsetSum,
  parseOffset,
  purchaseAfterOffset,
  purchaseRemaining,
  settledByOffset,
} from '@/lib/invoicing/offset'
import { correctionPaymentNote } from '@/lib/invoicing/sales-corrections-core'

describe('kompensata / potrącenie', () => {
  it('wpłata z korekty in minus to nie kompensata', () => {
    expect(isOffsetPayment({ method: 'compensation', note: correctionPaymentNote('KOR/1/2026') })).toBe(false)
    expect(isOffsetPayment({ method: 'compensation', note: 'Kompensata' })).toBe(true)
    expect(isOffsetPayment({ method: 'transfer', note: null })).toBe(false)
    expect(
      offsetSum([
        { amount: 100, method: 'compensation', note: null },
        { amount: '50.5', method: 'compensation', note: correctionPaymentNote('K1') },
        { amount: 20, method: 'transfer' },
      ]),
    ).toBe(100)
  })

  it('sprawdza kwotę, datę i dokument', () => {
    expect(parseOffset({ amount: '1 230,50', date: '2026-12-09', doc: ' NK/1 ' }, 2000)).toEqual({
      amount: 1230.5,
      date: '2026-12-09',
      doc: 'NK/1',
    })
    expect(parseOffset({ amount: '0', date: '2026-12-09' }, 10)).toBe('amount')
    expect(parseOffset({ amount: '11', date: '2026-12-09' }, 10)).toBe('too_much')
    expect(parseOffset({ amount: '5', date: '' }, 10)).toBe('date')
  })

  it('zakup: część kompensatą, potem reszta', () => {
    const inv = { gross_amount: 1000, payment_status: 'unpaid', paid_amount: null, offset_amount: 0 }
    expect(purchaseRemaining(inv)).toBe(1000)
    const a = purchaseAfterOffset(inv, 400)
    expect(a).toEqual({ paid_amount: 400, payment_status: 'partial', offset_amount: 400 })
    const b = purchaseAfterOffset({ ...inv, ...a }, 600)
    expect(b).toEqual({ paid_amount: 1000, payment_status: 'paid', offset_amount: 1000 })
    expect(settledByOffset(b.payment_status, b.offset_amount, b.paid_amount)).toBe(true)
  })

  it('znaczek „kompensata” tylko gdy cała zapłata to kompensata', () => {
    expect(settledByOffset('paid', 300, 1000)).toBe(false)
    expect(settledByOffset('paid', 1000, 1000)).toBe(true)
    expect(settledByOffset('partial', 300, 300)).toBe(false)
    expect(settledByOffset('paid', 0, 1000)).toBe(false)
  })
})
