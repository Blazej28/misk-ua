import { describe, expect, it } from 'vitest'
import { jpkDeadline, stKrExempt } from '@/lib/gl/jpk-deadline'

// rozporządzenie MFiG z 29.10.2026 (Dz.U. 2026 poz. 1444) – lata podatkowe rozpoczęte w 2026–2028
describe('zwolnienie z JPK_ST_KR za lata 2026–2028', () => {
  it('rok kalendarzowy 2026–2028 zwolniony, 2025 i 2029 nie', () => {
    expect(stKrExempt(2026)).toBe(true)
    expect(stKrExempt(2028)).toBe(true)
    expect(stKrExempt(2025)).toBe(false)
    expect(stKrExempt(2029)).toBe(false)
  })
  it('rok podatkowy inny niż kalendarzowy liczy się od początku roku', () => {
    // 1.07.2025–30.06.2026: rozpoczęty w 2025 → bez zwolnienia
    expect(stKrExempt(2026, '2026-06-30')).toBe(false)
    // 1.07.2028–30.06.2029: rozpoczęty w 2028 → zwolniony
    expect(stKrExempt(2029, '2029-06-30')).toBe(true)
  })
  it('jpkDeadline zwraca znacznik zwolnienia i dalej termin JPK_KR_PD', () => {
    const d = jpkDeadline(2026, null, new Date('2026-12-16T10:00:00Z'))
    expect(d.due).toBe('2027-07-31')
    expect(d.stKrExempt).toBe(true)
  })
})
