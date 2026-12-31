import { describe, expect, it } from 'vitest'
import { estimateMzpMonths, mzpCounter } from '@/lib/zus/mzp-months'

describe('szacunek miesięcy Małego ZUS Plus', () => {
  it('po preferencyjnym, przychód w limicie – wszystkie miesiące możliwe', () => {
    // start 2022-01-01 bez ulgi: preferencyjny do 2023-12, MZP możliwy od 2024-01
    const e = estimateMzpMonths({
      businessStart: '2022-01-01',
      usedUlga: false,
      revenueByYear: { 2023: 80_000, 2024: 90_000, 2025: 100_000 },
      upTo: '2026-11',
    })
    expect(e.from).toBe('2024-01')
    expect(e.possible).toBe(35)
    expect(e.unknown).toBe(0)
  })
  it('rok ponad limit nie liczy się, brak ksiąg = bez danych', () => {
    const e = estimateMzpMonths({
      businessStart: '2022-01-01',
      usedUlga: false,
      revenueByYear: { 2024: 150_000, 2025: 100_000 },
      upTo: '2026-11',
    })
    expect(e.possible).toBe(11)
    expect(e.unknown).toBe(12)
    expect(e.missingYears).toEqual([2023])
  })
  it('okno 60 miesięcy i start ulgi w 2020', () => {
    const e = estimateMzpMonths({
      businessStart: null,
      usedUlga: false,
      revenueByYear: { 2021: 1, 2022: 1, 2023: 1, 2024: 1, 2025: 1 },
      upTo: '2026-11',
    })
    expect(e.from).toBe('2021-12')
    expect(e.unknown).toBe(1)
    expect(e.possible).toBe(59)
  })
})

describe('licznik po zatwierdzeniu', () => {
  it('dolicza miesiące 05 90 z plików KEDU po dacie stanu, przed miesiącem deklaracji', () => {
    const c = mzpCounter({
      month: '2026-12',
      baseline: 30,
      baselineUntil: '2026-08',
      keduMonths: [
        { month: '2026-08', title_code: '0590' },
        { month: '2026-09', title_code: '0590' },
        { month: '2026-10', title_code: '0590' },
        { month: '2026-11', title_code: '0510' },
        { month: '2026-12', title_code: '0590' },
      ],
    })
    expect(c).toEqual({ verified: true, usedBefore: 32, left: 4, fromKedu: 2 })
  })
  it('bez zatwierdzenia – brak licznika', () => {
    expect(mzpCounter({ month: '2026-12', baseline: null, baselineUntil: null, keduMonths: [] }).verified).toBe(false)
  })
})
