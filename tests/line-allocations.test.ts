import { describe, it, expect } from 'vitest'
import { linesFromFa, groupLinesByInvoiceProject } from '@/lib/invoicing/line-allocations-core'

describe('linesFromFa', () => {
  it('liczy brutto z netto i stawki, grosze z faktury dopisuje do największej pozycji', () => {
    const out = linesFromFa(
      [
        { no: '1', name: 'Rura', qty: '3', unit: 'szt', net: '100.00', rate: '23' },
        { no: '2', name: 'Kolano', qty: '1', unit: 'szt', net: '193.50', rate: '23' },
      ],
      { net_amount: 293.5, gross_amount: 361.01 },
    )
    expect(out.map(l => l.net_amount)).toEqual([100, 193.5])
    expect(out.reduce((s, l) => s + l.gross_amount, 0)).toBeCloseTo(361.01, 2)
    expect(out[0].gross_amount).toBe(123)
  })

  it('pozycje brutto (P_11A) i stawka zw', () => {
    const out = linesFromFa(
      [
        { no: '1', name: 'A', gross: '123.00', rate: '23' },
        { no: '2', name: 'B', net: '50', rate: 'zw' },
      ],
      { net_amount: 150, gross_amount: 173 },
    )
    expect(out[0]).toMatchObject({ net_amount: 100, gross_amount: 123 })
    expect(out[1]).toMatchObject({ net_amount: 50, gross_amount: 50 })
  })

  it('bez pozycji w XML: jedna pozycja „Cała faktura”', () => {
    const out = linesFromFa([], { net_amount: 10, gross_amount: 12.3 })
    expect(out).toEqual([{ line_no: 1, name: 'Cała faktura', quantity: null, unit: null, vat_rate: null, net_amount: 10, gross_amount: 12.3 }])
  })

  it('powtórzone numery pozycji dostają unikalne numery', () => {
    const out = linesFromFa(
      [
        { no: '1', name: 'A', net: '1', rate: '23' },
        { no: '1', name: 'B', net: '1', rate: '23' },
      ],
      { net_amount: 2, gross_amount: 2.46 },
    )
    expect(new Set(out.map(l => l.line_no)).size).toBe(2)
  })
})

describe('groupLinesByInvoiceProject', () => {
  it('sumuje pozycje tej samej faktury i projektu', () => {
    const g = groupLinesByInvoiceProject([
      { invoice_id: 'f1', project_id: 'p1', net_amount: 10, gross_amount: 12.3, name: 'A' },
      { invoice_id: 'f1', project_id: 'p1', net_amount: 5, gross_amount: 6.15, name: 'B' },
      { invoice_id: 'f1', project_id: 'p2', net_amount: 1, gross_amount: 1.23, name: 'C' },
    ])
    expect(g).toEqual([
      { invoice_id: 'f1', project_id: 'p1', net: 15, gross: 18.45, names: ['A', 'B'] },
      { invoice_id: 'f1', project_id: 'p2', net: 1, gross: 1.23, names: ['C'] },
    ])
  })
})
