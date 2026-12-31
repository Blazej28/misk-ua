import { describe, it, expect } from 'vitest'
import { linesFromFa, groupLinesByInvoiceProject, summarizeLines } from '@/lib/invoicing/line-allocations-core'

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
    expect(out).toEqual([
      {
        line_no: 1,
        name: 'Cała faktura',
        quantity: null,
        unit: null,
        vat_rate: null,
        net_amount: 10,
        gross_amount: 12.3,
      },
    ])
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

describe('summarizeLines', () => {
  const l = (net: number, gross: number, category_id: string | null, project_id: string | null = null) => ({
    net_amount: net,
    gross_amount: gross,
    category_id,
    project_id,
    scope_id: null,
  })
  it('sumuje netto i brutto według kategorii, pozycje bez kategorii osobno', () => {
    const rows = [
      l(1600, 1968, 'mat'),
      l(10.72, 13.19, 'uzyt'),
      l(4.06, 4.99, 'uzyt'),
      l(110, 135.3, 'mat'),
      l(1, 1.23, null),
    ]
    expect(summarizeLines(rows, 'category_id')).toEqual([
      { id: 'mat', net: 1710, gross: 2103.3, count: 2 },
      { id: 'uzyt', net: 14.78, gross: 18.18, count: 2 },
      { id: '', net: 1, gross: 1.23, count: 1 },
    ])
  })
  it('według projektu: puste = koszt ogólny', () => {
    const rows = [l(10, 12.3, 'a', 'p1'), l(5, 6.15, 'a', null), l(1, 1.23, 'b', 'p1')]
    expect(summarizeLines(rows, 'project_id')).toEqual([
      { id: 'p1', net: 11, gross: 13.53, count: 2 },
      { id: '', net: 5, gross: 6.15, count: 1 },
    ])
  })
})
