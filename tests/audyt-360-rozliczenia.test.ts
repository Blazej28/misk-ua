import { describe, expect, it } from 'vitest'
import { packageCharge, withFreeTrial, type CompanyPackage } from '@/lib/service-panel/core'

/** Audyt 360° z 22.12.2026, sekcja „Finanse i rozliczenia” (F01, F04): odtworzenie odchyleń R17 i R20–R23. */
const premium = { code: 'firma_pro', name: 'Premium', price_net: 649, yearly_months: 10 }
const yearly = (since: string): CompanyPackage => ({
  package_code: 'firma_pro',
  price_override: null,
  discount_pct: 0,
  billing_period: 'year',
  office_pays: false,
  since,
  note: null,
})
const year = (y: number) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`)
const sum = (y: number, cp: CompanyPackage, promo: Parameters<typeof packageCharge>[3]) =>
  year(y).reduce((s, m) => s + packageCharge(m, premium, cp, promo).amount, 0)

describe('F01: roczny pakiet po okresie próbnym', () => {
  it('R17: rejestracja 1.01, próba do 15.01, rok płatny raz w 2027', () => {
    expect(sum(2027, yearly('2027-01-15'), withFreeTrial(null, '2027-01-01'))).toBe(6490)
  })
  it('R20: bez próby też raz', () => {
    expect(sum(2027, yearly('2027-01-15'), null)).toBe(6490)
  })
  it('każdy dzień rejestracji w roku: dokładnie jedna roczna opłata w ciągu 12 miesięcy od końca próby', () => {
    for (let d = new Date('2027-01-01T00:00:00Z'); d.getUTCFullYear() === 2027; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10)
      const promo = withFreeTrial(null, day)!
      const cp = yearly(promo.free_until!)
      const from = promo.free_until!.slice(0, 7)
      const months = [...year(2027), ...year(2028), ...year(2029)].filter(m => m >= from).slice(0, 24)
      const billed = months.filter(m => packageCharge(m, premium, cp, promo).amount > 0)
      expect(billed, day).toEqual([from, `${Number(from.slice(0, 4)) + 1}${from.slice(4)}`])
    }
  })
})
