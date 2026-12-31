import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { dueDates } from '@/lib/settlement/zus'
import { dueDateFor as officeDueDate } from '@/lib/office/core'
import { effectiveDueDate, taxDueDate, withEffectiveDue } from '@/lib/tax/due-dates'

describe('jeden termin podatku na wszystkich ekranach (UX-06)', () => {
  it.skipIf(IS_UA).each([
    ['2026-11', '2026-12-28'],
    ['2026-12', '2027-01-25'],
    ['2027-03', '2027-04-26'],
    ['2027-11', '2027-12-27'],
    ['2028-11', '2028-12-27'],
  ])('VAT za %s → %s w Rozliczeniu miesiąca, Zobowiązaniach i u klientów biura', (month, due) => {
    expect(dueDates(month).vat).toBe(due)
    expect(taxDueDate('VAT', month)).toBe(due)
    expect(officeDueDate(month, 25, 'VAT')).toBe(due)
  })
  it('ZUS wg formy prawnej: osoba prawna do 15., pozostali do 20. (przesunięte na dzień roboczy)', () => {
    expect(taxDueDate('ZUS', '2026-11', 'sp_zoo')).toBe(dueDates('2026-11', 'sp_zoo').zus)
    expect(taxDueDate('ZUS', '2026-11', 'jdg')).toBe('2026-12-21')
  })
  it.skipIf(IS_UA)(
    'zapisany termin w dzień wolny pokazujemy jako dzień roboczy, własny termin księgowej zostaje',
    () => {
      expect(effectiveDueDate('VAT', '2026-12-25')).toBe('2026-12-28')
      expect(effectiveDueDate('VAT', '2026-12-22')).toBe('2026-12-22')
      expect(effectiveDueDate('FEE', '2026-12-25')).toBe('2026-12-25')
      expect(effectiveDueDate('VAT', null)).toBeNull()
      expect(withEffectiveDue([{ tax_type: 'PIT', due_date: '2026-12-20', x: 1 }])).toEqual([
        { tax_type: 'PIT', due_date: '2026-12-21', x: 1 },
      ])
    },
  )
})
