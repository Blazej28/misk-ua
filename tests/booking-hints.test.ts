import { describe, expect, it } from 'vitest'
import { hintForInvoices, lastCategoryBySeller } from '@/lib/ksef/booking-hints'

describe('Pamięć dostawcy przy księgowaniu', () => {
  const rows = [
    { seller_nip: '525-000-00-01', kpir_category: 'other_expenses' },
    { seller_nip: '5250000001', kpir_category: 'other_expenses' },
    { seller_nip: '5250000001', kpir_category: 'goods' },
    { seller_nip: '7790000002', kpir_category: 'side_costs' },
    { seller_nip: null, kpir_category: 'goods' },
  ]
  it('bierze kategorię ostatniej faktury od NIP-u i liczy powtórzenia', () => {
    expect(lastCategoryBySeller(rows)).toEqual({
      '5250000001': { kpir_category: 'other_expenses', count: 2, mixed: true },
      '7790000002': { kpir_category: 'side_costs', count: 1 },
    })
  })
  it('podpowiada tylko, gdy wszyscy znani dostawcy mają tę samą kategorię', () => {
    const hints = lastCategoryBySeller(rows)
    expect(hintForInvoices(['5250000001', '1110000000'], hints)).toEqual({
      kpir_category: 'other_expenses',
      known: 1,
      total: 2,
      mixed: true,
    })
    expect(hintForInvoices(['5250000001', '7790000002'], hints)).toBeNull()
    expect(hintForInvoices(['1110000000'], hints)).toBeNull()
  })
  it('jednolita historia dostawcy nie jest oznaczona jako mieszana', () => {
    const fuel = (c: string) => ({ seller_nip: '7740001454', kpir_category: c })
    const hint = (rows: ReturnType<typeof fuel>[]) => hintForInvoices(['7740001454'], lastCategoryBySeller(rows))
    expect(hint([fuel('car_business'), fuel('car_business')])?.mixed).toBeUndefined()
    expect(hint([fuel('car_business'), fuel('car_mixed')])?.mixed).toBe(true)
  })
})
