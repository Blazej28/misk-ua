import { describe, it, expect } from 'vitest'
import { addMonthsYmd, cleanPartner, partnerPctFor, partnerTerms, partnerUntil } from '@/lib/referral-program/core'

describe('stawka partnerska programu polecającego', () => {
  const p = partnerTerms({ partner_pct: 25, partner_months: 24, partner_since: '2026-12-11' })

  it('czyta warunki z linku; brak procentu = brak stawki', () => {
    expect(p).toEqual({ pct: 25, months: 24, since: '2026-12-11' })
    expect(partnerTerms({ partner_pct: null, partner_months: 24 })).toBeNull()
    expect(partnerTerms(null)).toBeNull()
  })

  it('przesuwa daty o miesiące', () => {
    expect(addMonthsYmd('2026-12-11', 24)).toBe('2028-12-11')
    expect(addMonthsYmd('2027-01-31', 1)).toBe('2027-02-28')
  })

  it('25% przez 24 miesiące od przyjścia firmy, potem zwykła stawka', () => {
    expect(partnerPctFor(p, 1, '2027-01-15', '2027-02-01')).toBe(25)
    expect(partnerPctFor(p, 1, '2027-01-15', '2029-01-14')).toBe(25)
    expect(partnerPctFor(p, 1, '2027-01-15', '2029-01-15')).toBeNull()
    expect(partnerUntil(p, '2027-01-15')).toBe('2029-01-15')
  })

  it('tylko poziom 1 i tylko firmy, które przyszły od daty startu', () => {
    expect(partnerPctFor(p, 2, '2027-01-15', '2027-02-01')).toBeNull()
    expect(partnerPctFor(p, 3, '2027-01-15', '2027-02-01')).toBeNull()
    expect(partnerPctFor(p, 1, '2026-12-01', '2027-02-01')).toBeNull()
  })

  it('waliduje dane z panelu', () => {
    expect(cleanPartner('25', '24')).toEqual({ pct: 25, months: 24 })
    expect(cleanPartner('', '24')).toBeNull()
    expect(cleanPartner('60', '24')).toHaveProperty('error')
    expect(cleanPartner('25', '0')).toHaveProperty('error')
  })
})
