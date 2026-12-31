import { describe, expect, it } from 'vitest'
import { bookInput, dualPlan, hasBookPlan, type AssetInput } from '@/lib/assets/depreciation'
import { monthlyBookTax, type FixedAsset } from '@/lib/assets/server'

const base: AssetInput = {
  id: 'a1',
  name: 'Maszyna',
  initial_value: 12000,
  commissioning_date: '2026-01-15',
  method: 'linear',
  rate: 20,
}
const asset = (p: Partial<FixedAsset>): FixedAsset =>
  ({
    ...base,
    company_id: 'c',
    kind: 'st',
    inventory_number: null,
    kst: null,
    acquisition_date: null,
    document_number: null,
    ksef_invoice_id: null,
    liquidation_reason: null,
    location: null,
    person_responsible: null,
    notes: null,
    ...p,
  }) as FixedAsset

describe('plan bilansowy i podatkowy', () => {
  it('bez osobnego planu bilansowy = podatkowy', () => {
    expect(hasBookPlan(base)).toBe(false)
    const p = dualPlan(base, '2026-12')
    expect(p[0]).toMatchObject({ month: '2026-02', book: 200, tax: 200, taxCost: 200, nkup: 0, extraTaxCost: 0 })
    expect(p).toHaveLength(11)
  })

  it('stawka bilansowa wyższa: nadwyżka to NKUP', () => {
    const a = { ...base, book_method: 'linear' as const, book_rate: 30 }
    const p = dualPlan(a, '2026-12')
    expect(p[0]).toMatchObject({ book: 300, tax: 200, nkup: 100, extraTaxCost: 0 })
  })

  it('jednorazowo podatkowo, liniowo bilansowo: koszt podatkowy spoza ksiąg', () => {
    const a = { ...base, method: 'one_time' as const, book_method: 'linear' as const, book_rate: 20 }
    const p = dualPlan(a, '2026-03')
    const jan = p.find(e => e.month === '2026-01')!
    expect(jan).toMatchObject({ book: 0, tax: 12000, extraTaxCost: 12000 })
    const feb = p.find(e => e.month === '2026-02')!
    expect(feb).toMatchObject({ book: 200, tax: 0, nkup: 200 })
  })

  it('samochód ponad limit: część odpisu jest NKUP także bez planu bilansowego', () => {
    const car = { ...base, initial_value: 300000, cost_limit: 150000 }
    expect(bookInput(car).cost_limit).toBeNull()
    const p = dualPlan(car, '2026-02')
    expect(p[0]).toMatchObject({ book: 5000, taxCost: 2500, nkup: 2500 })
  })

  it('monthlyBookTax rozdziela 071 i 072 i nie netuje różnic między składnikami', () => {
    const m = monthlyBookTax(
      [
        asset({ id: 'x', book_method: 'linear', book_rate: 30 }),
        asset({ id: 'y', kind: 'wnip', method: 'linear', rate: 50, book_method: 'linear', book_rate: 20 }),
        asset({ id: 'z', kind: 'wyp' }),
      ],
      2026,
    )
    expect(m[2]).toMatchObject({ st: 300, wnip: 200, book: 500, taxCost: 700, nkup: 100, extraTaxCost: 300 })
  })
})
