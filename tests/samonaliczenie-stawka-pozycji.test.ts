import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/ksef/exchange-rates', () => ({ ensureKsefExchangeRatesQuietly: async () => {} }))

import { reverseChargeRate } from '@/lib/jpk/vat-register'

// B5: stawka samonaliczenia z pozycji faktury zamiast zawsze 20%
describe('B5 stawka samonaliczenia', () => {
  it('jedna krajowa stawka na wszystkich pozycjach → ta stawka', () => {
    expect(reverseChargeRate(['7'])).toEqual({ rate: 0.07, fromLines: true })
    expect(reverseChargeRate(['20', '20'])).toEqual({ rate: 0.2, fromLines: true })
    expect(reverseChargeRate(['14%'])).toEqual({ rate: 0.14, fromLines: true })
  })
  it('„oo”, „np”, różne stawki albo brak pozycji → 20% z uwagą', () => {
    expect(reverseChargeRate(['oo'])).toEqual({ rate: 0.2, fromLines: false })
    expect(reverseChargeRate(['np I'])).toEqual({ rate: 0.2, fromLines: false })
    expect(reverseChargeRate(['7', '20'])).toEqual({ rate: 0.2, fromLines: false })
    expect(reverseChargeRate([])).toEqual({ rate: 0.2, fromLines: false })
  })
})
