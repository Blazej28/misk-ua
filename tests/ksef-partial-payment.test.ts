import { describe, expect, it } from 'vitest'
import { parseAmount, partialPayment, remaining } from '@/lib/ksef/partial-payment'

describe('częściowa zapłata faktury', () => {
  it('odczytuje kwotę z przecinkiem i spacjami', () => {
    expect(parseAmount('1 234,50')).toBe(1234.5)
    expect(parseAmount('100')).toBe(100)
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('1,234')).toBeNull()
  })
  it('wyznacza status', () => {
    expect(partialPayment(500, 1230)).toEqual({ payment_status: 'partial', paid_amount: 500 })
    expect(partialPayment(1230, 1230)).toEqual({ payment_status: 'paid', paid_amount: 1230 })
    expect(partialPayment(2000, 1230)).toEqual({ payment_status: 'paid', paid_amount: 1230 })
    expect(partialPayment(0, 1230)).toEqual({ payment_status: 'unpaid', paid_amount: null })
  })
  it('liczy pozostałą kwotę', () => {
    expect(remaining(1230, 500)).toBe(730)
    expect(remaining(100, null)).toBe(100)
    expect(remaining(100, 150)).toBe(0)
  })
})
