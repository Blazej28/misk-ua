import { describe, expect, it } from 'vitest'
import { dueDateFor } from '@/lib/office/core'

// art. 12 § 5 Ordynacji podatkowej – termin w sobotę / dzień wolny → następny dzień roboczy
describe('terminy klientów biura w dniu roboczym', () => {
  it('ZUS 15. w sobotę 15.05.2027 → poniedziałek 17.05.2027', () => {
    expect(dueDateFor('2027-04', 15, 'ZUS')).toBe('2027-05-17')
  })
  it('PIT 20. w sobotę 20.02.2027 → 22.02.2027; ZUS 20.12.2026 (niedziela) → 21.12.2026', () => {
    expect(dueDateFor('2027-01', 20, 'PIT')).toBe('2027-02-22')
    expect(dueDateFor('2026-11', 20, 'ZUS')).toBe('2026-12-21')
  })
  it('VAT 25. w dniu roboczym – bez zmian', () => {
    expect(dueDateFor('2026-12', 25, 'VAT')).toBe('2027-01-25')
  })
  it('opłata biura i „Inne” – dzień z szablonu, bez przesunięcia', () => {
    expect(dueDateFor('2027-01', 20, 'FEE')).toBe('2027-02-20')
    expect(dueDateFor('2027-01', 20, 'OTHER')).toBe('2027-02-20')
    expect(dueDateFor('2027-01', 20)).toBe('2027-02-20')
  })
})
