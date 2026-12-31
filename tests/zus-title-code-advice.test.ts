import { describe, expect, it } from 'vitest'
import { adviseTitleCode, startPeriods } from '@/lib/zus/title-code-advice'

const params = { prefBase: 1441.8, bigBase: 5652 }
const base = { usedUlga: false, prevYear: null, taxForm: 'skala' as const, params }

describe('okresy ulgi na start i preferencyjnego ZUS', () => {
  it('start 1. dnia miesiąca: ten miesiąc jest pierwszym pełnym', () => {
    expect(startPeriods('2025-03-01', true)).toEqual({ firstFull: '2025-03', ulgaLast: '2025-08', prefLast: '2027-08' })
  })
  it('start w środku miesiąca: liczymy od następnego', () => {
    expect(startPeriods('2025-03-15', true)).toEqual({ firstFull: '2025-04', ulgaLast: '2025-09', prefLast: '2027-09' })
    expect(startPeriods('2025-03-15', false)).toEqual({ firstFull: '2025-04', ulgaLast: null, prefLast: '2027-03' })
  })
})

describe('podpowiedź kodu tytułu', () => {
  it('po uldze na start podpowiada 05 70 i zmianę zgłoszeń', () => {
    const a = adviseTitleCode({
      ...base,
      month: '2025-10',
      current: '0540',
      businessStart: '2025-03-15',
      usedUlga: true,
    })
    expect(a.expected).toBe('0570')
    expect(a.change).toContain('ZWUA')
  })
  it('po 24 miesiącach preferencyjnego – pełny ZUS, gdy przychód ponad limit', () => {
    const a = adviseTitleCode({
      ...base,
      month: '2026-11',
      current: '0570',
      businessStart: '2024-06-01',
      prevYear: { revenue: 200_000, income: 90_000 },
    })
    expect(a.prefLast).toBe('2026-05')
    expect(a.expected).toBe('0510')
    expect(a.mzp?.eligible).toBe(false)
  })
  it('po preferencyjnym – Mały ZUS Plus, gdy przychód w limicie, z szacunkiem podstawy', () => {
    const a = adviseTitleCode({
      ...base,
      month: '2026-11',
      current: '0570',
      businessStart: '2024-06-01',
      prevYear: { revenue: 100_000, income: 60_000 },
    })
    expect(a.expected).toBe('0590')
    expect(a.mzp?.baseEstimate).toBe(2500)
  })
  it('limit proporcjonalny przy krótszym roku i brak MZP przy < 60 dniach', () => {
    const a = adviseTitleCode({
      ...base,
      month: '2026-01',
      current: '0510',
      businessStart: '2025-07-01',
      prevYear: { revenue: 61_000, income: 30_000 },
    })
    expect(a.mzp?.limit).toBeCloseTo(60_493.15, 1)
    expect(a.mzp?.eligible).toBe(false)
    const b = adviseTitleCode({
      ...base,
      month: '2026-01',
      current: '0510',
      businessStart: '2025-11-15',
      prevYear: { revenue: 1000, income: 500 },
    })
    expect(b.mzp?.eligible).toBe(false)
  })
  it('pełny ZUS w okresie preferencyjnym to wybór – bez alarmu', () => {
    const a = adviseTitleCode({ ...base, month: '2026-01', current: '0510', businessStart: '2025-06-01' })
    expect(a.expected).toBe('0570')
    expect(a.change).toContain('Można przejść')
  })
  it('bez daty rozpoczęcia: Mały ZUS Plus ponad limit podpowiada pełny ZUS', () => {
    const a = adviseTitleCode({
      ...base,
      month: '2026-03',
      current: '0590',
      businessStart: null,
      prevYear: { revenue: 130_000, income: 50_000 },
    })
    expect(a.expected).toBe('0510')
  })
  it('zgodny kod – bez zmiany', () => {
    const a = adviseTitleCode({
      ...base,
      month: '2025-05',
      current: '0540',
      businessStart: '2025-03-01',
      usedUlga: true,
    })
    expect(a.change).toBeNull()
  })
})
