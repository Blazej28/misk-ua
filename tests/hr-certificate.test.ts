import { describe, it, expect } from 'vitest'
import { averagePay, fteLabel, isFemale } from '@/lib/hr/certificate'

describe('zaświadczenie o zatrudnieniu', () => {
  it('średnia z ostatnich miesięcy, sumuje kilka wypłat w miesiącu', () => {
    const r = averagePay(
      [
        { month: '2026-09', gross: 6000, net: 4400 },
        { month: '2026-10', gross: 6000, net: 4400 },
        { month: '2026-11', gross: 5000, net: 3700 },
        { month: '2026-11', gross: 1000, net: 700 },
        { month: '2026-08', gross: 9000, net: 6000 },
      ],
      3,
    )
    expect(r.months.map(m => m.month)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(r.avgGross).toBe(6000)
    expect(r.avgNet).toBe(4400)
  })
  it('płeć z PESEL i etat', () => {
    expect(isFemale('02070803628')).toBe(true)
    expect(isFemale('02070803611')).toBe(false)
    expect(fteLabel(20)).toBe('wymiarze 1/2 etatu')
    expect(fteLabel(40)).toBe('pełnym wymiarze czasu pracy')
  })
})
