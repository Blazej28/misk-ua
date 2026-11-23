import { describe, expect, it } from 'vitest'
import { annualHealth, childRelief, computeAnnual } from '@/lib/pit/annual'

describe('roczne PIT', () => {
  it('PIT-37: etat, skala, ulga na dwoje dzieci, zwrot', () => {
    const r = computeAnnual({ form: 'PIT-37', year: 2026, employment: [{ payer: 'X', revenue: 100_000, costs: 3000, social: 13_710, advance: 7_500 }], children: [{ months: 12 }, { months: 12 }] })
    expect(r.base).toBe(83_290)
    expect(r.tax).toBe(Math.round(83_290 * 0.12 - 3600))
    expect(r.reliefs).toBeCloseTo(2224.08, 2)
    expect(r.refund).toBe(7500 - r.taxDue)
  })
  it('wspólne rozliczenie zmniejsza podatek przy progu', () => {
    const solo = computeAnnual({ form: 'PIT-37', year: 2026, employment: [{ payer: 'X', revenue: 200_000, costs: 0, social: 0, advance: 0 }] })
    const joint = computeAnnual({ form: 'PIT-37', year: 2026, employment: [{ payer: 'X', revenue: 200_000, costs: 0, social: 0, advance: 0 }], spouse: { income: 0, social: 0, advances: 0 } })
    expect(joint.tax).toBeLessThan(solo.tax)
    expect(joint.tax).toBe(2 * (100_000 * 0.12 - 3600))
  })
  it('PIT-36L z limitem zdrowotnej', () => {
    const r = computeAnnual({ form: 'PIT-36L', year: 2026, business: { revenue: 300_000, costs: 50_000, social: 20_000, health: 20_000, advancesPaid: 40_000 } })
    expect(r.base).toBe(250_000 - 20_000 - 14_100)
    expect(r.tax).toBe(Math.round(r.base * 0.19))
  })
  it('PIT-28 wg stawek', () => {
    const r = computeAnnual({ form: 'PIT-28', year: 2026, business: { revenue: 100_000, costs: 0, revenueByRate: { '12': 100_000 }, social: 0, health: 0, advancesPaid: 0 } })
    expect(r.tax).toBe(12_000)
  })
  it('PIT-38 krypto i papiery', () => {
    const r = computeAnnual({ form: 'PIT-38', year: 2026, capital: { revenue: 10_000, costs: 4_000, foreignTaxPaid: 100, cryptoRevenue: 1_000, cryptoCosts: 3_000, cryptoLossFromPrevYears: 0 } })
    expect(r.base).toBe(6000)
    expect(r.taxDue).toBe(1140 - 100)
  })
  it('ulga na jedno dziecko z limitem dochodu', () => {
    expect(childRelief([{ months: 12 }], 60_000, false)).toBe(0)
    expect(childRelief([{ months: 6 }], 50_000, false)).toBeCloseTo(556.02, 2)
  })
  it('roczna zdrowotna skala', () => {
    const h = annualHealth('skala', 200_000, 20_000, 0, 10_000, 2026)
    expect(h.due).toBe(16_200)
    expect(h.toPay).toBe(6_200)
  })
})
