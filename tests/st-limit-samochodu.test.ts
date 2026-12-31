import { describe, expect, it } from 'vitest'
import { assetFormWarnings, carCostLimit, isPassengerCarKst } from '@/lib/assets/car-limit'

//
describe('limit wartości samochodu osobowego', () => {
  it('od 2026: 225 000 elektryczny, 150 000 CO2 < 50, 100 000 pozostałe', () => {
    expect(carCostLimit('electric', '2026-03-01')).toBe(225_000)
    expect(carCostLimit('low_co2', '2026-03-01')).toBe(150_000)
    expect(carCostLimit('high_co2', '2027-01-10')).toBe(100_000)
    expect(carCostLimit('high_co2', null)).toBe(100_000)
  })
  it('auto wprowadzone do ewidencji przed 2026: 150 000 (elektryczne 225 000)', () => {
    expect(carCostLimit('high_co2', '2025-12-31')).toBe(150_000)
    expect(carCostLimit('electric', '2025-06-01')).toBe(225_000)
  })
  it('KŚT 741 = samochód osobowy', () => {
    expect(isPassengerCarKst('741')).toBe(true)
    expect(isPassengerCarKst(' 741 ')).toBe(true)
    expect(isPassengerCarKst('742')).toBe(false)
  })
})

describe('uwagi w formularzu środka trwałego', () => {
  const base = { kind: 'st', kst: '741', method: 'linear', initial_value: 200_000, cost_limit: null }
  it('auto 200 000 bez limitu → uwaga; z limitem albo tańsze niż 100 000 → bez uwagi', () => {
    expect(assetFormWarnings(base)[0]).toMatch(/Limitu wartości/)
    expect(assetFormWarnings({ ...base, cost_limit: 100_000 })).toEqual([])
    expect(assetFormWarnings({ ...base, initial_value: 90_000 })).toEqual([])
  })
  it('jednorazowo: auto osobowe, grupa spoza 3–8, pozostałe powyżej 10 000', () => {
    expect(assetFormWarnings({ ...base, method: 'one_time', cost_limit: 150_000 })[0]).toMatch(/liniową/)
    expect(
      assetFormWarnings({ ...base, kst: '101', method: 'one_time', initial_value: 50_000, cost_limit: null })[0],
    ).toMatch(/grup 3–8/)
    expect(
      assetFormWarnings({ ...base, kst: '491', method: 'one_time', initial_value: 50_000, cost_limit: null })[0],
    ).toMatch(/mały podatnik/)
    expect(assetFormWarnings({ ...base, kst: '491', method: 'one_time', initial_value: 9_000 })).toEqual([])
  })
  it('wyposażenie – bez uwag', () => {
    expect(assetFormWarnings({ ...base, kind: 'wyp' })).toEqual([])
  })
})

// Teksty jednolite: PIT art. 22k ust. 1, 7, 14 (Dz.U. 2026 poz. 592), CIT art. 16k (Dz.U. 2026 poz. 554)
describe('amortyzacja jednorazowa i degresywna wg art. 22k / 16k', () => {
  const st = { kind: 'st', method: 'one_time', initial_value: 50_000, cost_limit: null }
  it('grupa 4–6, 8: de minimis albo nowy środek do 100 000 грн', () => {
    expect(assetFormWarnings({ ...st, kst: '491' })[0]).toMatch(/100 000 грн rocznie/)
  })
  it('grupa 7 (bez osobowych): tylko de minimis', () => {
    const w = assetFormWarnings({ ...st, kst: '742' })[0]
    expect(w).toMatch(/de minimis/)
    expect(w).not.toMatch(/100 000/)
  })
  it('degresywna: samochód osobowy i grupy spoza 3–8 → uwaga; grupa 4 – bez uwagi', () => {
    const d = { ...st, method: 'degressive' }
    expect(assetFormWarnings({ ...d, kst: '741', cost_limit: 150_000 })[0]).toMatch(/degresywną/)
    expect(assetFormWarnings({ ...d, kst: '101' })[0]).toMatch(/grup 3–6 i 8/)
    expect(assetFormWarnings({ ...d, kst: '491' })).toEqual([])
  })
})
