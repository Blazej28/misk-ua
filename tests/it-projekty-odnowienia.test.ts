import { describe, expect, it } from 'vitest'
import { renewalMessage, renewalStage } from '@/lib/it-projects/renewals'

describe('projekty informatyczne – przypomnienie o odnowieniu', () => {
  it('progi 30, 7 i 1 dzień; pominięty dzień nie gubi przypomnienia', () => {
    const at = (today: string) => renewalStage('2027-01-28', today)
    expect(at('2026-12-28')).toBeNull()
    expect(at('2026-12-29')).toBe(30)
    expect(at('2027-01-20')).toBe(30)
    expect(at('2027-01-22')).toBe(7)
    expect(at('2027-01-27')).toBe(1)
    expect(at('2027-01-28')).toBe(1)
    expect(at('2027-01-29')).toBeNull()
  })
  it('treść mówi, co i kiedy', () => {
    const m = renewalMessage({ name: 'Domena firma.pl', renewal_date: '2027-01-28' }, 'Sklep', '2027-01-21')
    expect(m.title).toBe('Odnowienie za 7 dni: Domena firma.pl')
    expect(m.body).toContain('28.01.2027')
    expect(m.body).toContain('Sklep')
  })
})
