import { describe, expect, it } from 'vitest'
import { desiredIssues, isStockCategory, type InMove } from '@/lib/warehouse/project-issues-core'
import { stocktakeTotals } from '@/lib/warehouse/stocktake-core'

const mv = (inv: string, line: number, qty = 10): InMove => ({
  item_id: `item-${line}`,
  ksef_invoice_id: inv,
  line_no: line,
  qty,
  move_date: '2026-11-01',
  unit_price: 5,
  invoice_number: 'FV 1',
  seller_name: 'Hurtownia',
})

describe('wydania na budowę z przypisania faktur', () => {
  it('cała faktura na projekt: schodzą wszystkie pozycje; faktura rozbita: tylko przypisane pozycje', () => {
    const invoices = new Map([
      ['A', { project_id: 'P1', cost_split: false }],
      ['B', { project_id: null, cost_split: true }],
      ['C', { project_id: null, cost_split: false }],
    ])
    invoices.set('D', { project_id: 'P1', cost_split: false, to_stock: true } as never)
    const alloc = new Map([
      ['B:1', { project_id: 'P2' }],
      ['B:2', { project_id: null }],
      ['B:4', { project_id: 'P2', to_stock: true }],
    ])
    const out = desiredIssues([mv('A', 1), mv('A', 2), mv('B', 1), mv('B', 2), mv('B', 3), mv('B', 4), mv('C', 1), mv('D', 1)], invoices, alloc)
    // D i B:4 mają kategorię „Na magazyn”: zostają na stanie
    expect(out.map(o => `${o.ksef_invoice_id}:${o.line_no}>${o.project_id}`)).toEqual(['A:1>P1', 'A:2>P1', 'B:1>P2'])
    expect(isStockCategory('Na magazyn')).toBe(true)
    expect(isStockCategory('Materiał')).toBe(false)
  })
})

describe('remanent', () => {
  it('liczy spisane pozycje, różnice i ich wartość', () => {
    const t = stocktakeTotals([
      { expected: 10, counted: 8, unit_price: 2.5 },
      { expected: 4, counted: 4, unit_price: 10 },
      { expected: 3, counted: null, unit_price: 1 },
    ])
    expect(t).toEqual({ lines: 3, counted: 2, differences: 1, expectedValue: 68, countedValue: 60, diffValue: -5 })
  })
})
