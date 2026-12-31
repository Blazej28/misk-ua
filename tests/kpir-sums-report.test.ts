import { describe, expect, it } from 'vitest'
import { buildKpirSumsReport } from '@/lib/kpir/sums-report'
import type { KpirMonthSum } from '@/lib/kpir/book'

// Dane z przykładowego zestawienia „Podatkowa Księga Przychodów i Rozchodów – Październik 2026 Sumy” (MK):
// przychód, zakup towarów, wynagrodzenia, pozostałe wydatki miesiąc po miesiącu.
const SRC: [number, number, number, number][] = [
  [343929.0, 27064.56, 37382.0, 269910.13],
  [221000.0, 13989.43, 37382.0, 222634.7],
  [138936.88, 8722.9, 33235.2, 400716.74],
  [279000.0, 23289.31, 33373.0, 209510.49],
  [849537.43, 8297.65, 38179.0, 333026.31],
  [147450.0, 4380.0, 38047.82, 107610.24],
  [65000.0, 10626.33, 39679.0, 81270.04],
  [155484.0, 10976.64, 34873.0, 117858.94],
  [322720.6, 9400.0, 34765.92, 230022.5],
  [624577.44, 24325.34, 34765.92, 235634.13],
]
const months: KpirMonthSum[] = SRC.map(([k7, k10, k12, k13], i) => ({
  month: i + 1,
  k7,
  k8: 0,
  k9: k7,
  k10,
  k11: 0,
  k12,
  k13,
  k14: Math.round((k12 + k13) * 100) / 100,
  k15: 0,
  k16: 0,
  revenue: k7,
  costs: 0,
  byRate: {},
}))
const settings = {
  inventory_start: 17640.68,
  inventory_end: null,
  zus_variant: 'duzy',
  zus_sickness: true,
  zus_base_override: null,
  zus_accident_rate: null,
}

describe('Zestawienie sum KPiR', () => {
  const r = buildKpirSumsReport({ year: 2026, month: 10, months, settings })

  it('sumy miesiąca i ramka Przychód / Wydatki / Dochód jak w MK', () => {
    expect(r.monthSums.k9).toBe(624577.44)
    expect(r.monthSums.k14).toBe(270400.05)
    expect(r.box).toEqual({ revenue: 624577.44, costs: 294725.39, income: 329852.05 })
  })

  it('dochód bieżąco i narastająco', () => {
    expect(r.incomeCurrent[1]).toMatchObject({ revenue: 221000, costs: 274006.13, income: -53006.13 })
    expect(r.cumulative[9]).toMatchObject({ k9: 3147635.35, k10: 141072.16, k12: 361682.86, k14: 2569877.08 })
    expect(r.incomeCumulative[9]).toMatchObject({ costs: 2710949.24, income: 436686.11 })
  })

  it('dochód roczny ze spisem z natury (koniec roku nie wpisany = jak na początek)', () => {
    expect(r.annual).toMatchObject({
      inventoryStart: 17640.68,
      inventoryEnd: 17640.68,
      inventoryEndAssumed: true,
      costs: 2710949.24,
      income: 436686.11,
    })
    const withEnd = buildKpirSumsReport({
      year: 2026,
      month: 10,
      months,
      settings: { ...settings, inventory_end: 10000 },
    })
    expect(withEnd.annual.costs).toBe(2718589.92)
    expect(withEnd.annual.inventoryEndAssumed).toBe(false)
  })

  it('składki ZUS: rozbicie tylko w miesiącach ze składkami, zdrowotna z zaliczek', () => {
    const pitMonths = months.map(m => ({ month: m.month, social: m.month < 3 ? 0 : 1926.76, health: 800 }))
    const z = buildKpirSumsReport({ year: 2026, month: 10, months, settings, pitMonths }).zus!
    expect(z.rows).toHaveLength(10)
    expect(z.rows[0]).toMatchObject({ base: 0, social: 0, health: 800, total: 800 })
    expect(z.rows[2].base).toBeGreaterThan(0)
    expect(z.rows[2].emerytalna).toBeGreaterThan(0)
    expect(z.total.health).toBe(8000)
    expect(z.total.social).toBe(15414.08)
    expect(r.zus).toBeNull()
  })
})
