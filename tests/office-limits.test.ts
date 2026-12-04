import { describe, expect, it } from 'vitest'
import { eurRateFor, levelFor, limitChecks, vatExemptionLimit } from '@/lib/office/limits'

describe('limity roczne', () => {
  it('zwolnienie z VAT: 240 tys. zł od 2026 r.', () => {
    expect(vatExemptionLimit(2025)).toBe(200_000)
    expect(vatExemptionLimit(2026)).toBe(240_000)
  })

  it('kurs euro z 1.10.2026, później ostatni znany jako szacunek', () => {
    expect(eurRateFor(2026)).toEqual({ rate: 4.377, date: '1.10.2026', estimated: false })
    expect(eurRateFor(2027).estimated).toBe(true)
  })

  it('JDG zwolniona z VAT na ryczałcie: limit VAT i ryczałtu 8 754 000 zł', () => {
    const c = limitChecks({ legal_form: 'jdg', tax_form: 'ryczalt', vat_payer: false }, 200_000, 2026, '2026-12-04')
    expect(c.map(x => x.key)).toEqual(['vat', 'ryczalt'])
    expect(c[0].limit).toBe(240_000)
    expect(c[0].level).toBe('near')
    expect(c[1].limit).toBe(8_754_000)
    expect(c[1].level).toBe('ok')
  })

  it('JDG na skali: próg pełnych ksiąg 10 942 500 zł', () => {
    const c = limitChecks({ legal_form: 'jdg', tax_form: 'skala', vat_payer: true }, 11_000_000, 2026, '2026-12-04')
    expect(c).toHaveLength(1)
    expect(c[0].key).toBe('books')
    expect(c[0].limit).toBe(10_942_500)
    expect(c[0].level).toBe('over')
  })

  it('spółka z o.o. (CIT, VAT) nie ma tych limitów', () => {
    expect(limitChecks({ legal_form: 'spolka_zoo', tax_form: 'cit_19', vat_payer: true }, 5_000_000, 2026, '2026-06-30')).toEqual([])
  })

  it('prognoza: połowa roku i połowa limitu = blisko limitu', () => {
    const [vat] = limitChecks({ legal_form: 'jdg', tax_form: 'skala', vat_payer: false }, 130_000, 2026, '2026-07-02')
    expect(vat.projected).toBeGreaterThan(240_000)
    expect(vat.level).toBe('near')
    expect(levelFor(10, 10, 100)).toBe('ok')
    expect(levelFor(100, 100, 100)).toBe('over')
  })
})
