import { describe, it, expect } from 'vitest'
import { cleanBudgetLine, computeBudget, linesFromOffer, type BudgetLine, type CostEntry } from '@/lib/invoicing/project-budget-core'

const line = (p: Partial<BudgetLine>): BudgetLine => ({
  id: p.id ?? 'l',
  project_id: 'p',
  name: p.name ?? 'Pozycja',
  source: p.source ?? 'manual',
  category_id: p.category_id ?? null,
  scope_id: p.scope_id ?? null,
  planned_amount: p.planned_amount ?? 0,
  actual_manual: p.actual_manual ?? null,
  sale_amount: null,
  quantity: null,
  unit: null,
  offer_id: null,
  sort_order: p.sort_order ?? 0,
  notes: null,
})
const inv = (key: string, net: number, category_id: string | null, scope_id: string | null = null): CostEntry => ({ key, kind: 'invoice', net, category_id, scope_id, label: key })

describe('budżet projektu', () => {
  it('liczy wykonanie po kategorii i zakresie, każdy koszt raz, reszta bez pozycji', () => {
    const lines = [
      line({ id: 'mat', source: 'category', category_id: 'C1', planned_amount: 1000, sort_order: 0 }),
      line({ id: 'laz', source: 'scope', scope_id: 'S1', planned_amount: 500, sort_order: 1 }),
      line({ id: 'exp', source: 'expenses', planned_amount: 100, sort_order: 2 }),
      line({ id: 'man', source: 'manual', planned_amount: 300, actual_manual: 120, sort_order: 3 }),
      line({ id: 'lab', source: 'labor', planned_amount: 2000, sort_order: 4 }),
    ]
    const entries: CostEntry[] = [
      inv('a', 600, 'C1', 'S1'), // pasuje do obu – liczy się w pierwszej (mat)
      inv('b', 700, 'C1'),
      inv('c', 400, null, 'S1'),
      inv('d', 50, 'C9'),
      { key: 'e', kind: 'expense', net: 80, category_id: null, scope_id: null, label: 'farba' },
      { key: 'j', kind: 'journal', net: 30, category_id: null, scope_id: null, label: 'rachunki' },
    ]
    const b = computeBudget(lines, entries, 1500)
    const by = Object.fromEntries(b.rows.map(r => [r.id, r]))
    expect(by.mat.actual).toBe(1300)
    expect(by.mat.over).toBe(true)
    expect(by.mat.remaining).toBe(-300)
    expect(by.mat.pct).toBe(130)
    expect(by.laz.actual).toBe(400)
    expect(by.exp.actual).toBe(80)
    expect(by.man.actual).toBe(120)
    expect(by.lab.actual).toBe(1500)
    expect(b.unassigned.total).toBe(80) // d + rachunki z dziennika
    expect(b.plannedCost).toBe(3900)
    expect(b.actualCost).toBe(1300 + 400 + 80 + 120 + 1500 + 80)
  })

  it('czyści formularz: nazwa wymagana, kwoty z przecinkiem, id tylko dla właściwej reguły', () => {
    expect(cleanBudgetLine({ name: '  ' })).toBeNull()
    const l = cleanBudgetLine({ name: 'Materiały', source: 'category', category_id: '11111111-1111-1111-1111-111111111111', scope_id: '22222222-2222-2222-2222-222222222222', planned_amount: '1 234,50', actual_manual: '5' })!
    expect(l.planned_amount).toBe(1234.5)
    expect(l.scope_id).toBeNull()
    expect(l.actual_manual).toBeNull()
    expect(cleanBudgetLine({ name: 'X', source: 'cokolwiek' })!.source).toBe('manual')
  })

  it('tworzy pozycje z oferty: sprzedaż z ceny i rabatu, plan z kalkulacji', () => {
    const lines = linesFromOffer({
      id: 'o1',
      costing: { waste_pct: 10, overhead_pct: 32, profit_pct: 15, mode: 'cost' },
      items: [
        { name: 'Glazura', unit: 'm2', quantity: '10', unit_price: '100', discount_pct: '10', vat_rate: '23', costing: { base: '20', aux: '0', labor: '30' } },
        { name: 'Sprzątanie', unit: 'szt', quantity: '1', unit_price: '200', discount_pct: '0', vat_rate: '23' },
      ],
    })
    expect(lines).toHaveLength(2)
    expect(lines[0].sale_amount).toBe(900)
    expect(lines[0].planned_amount).toBe(520) // (20 × 1,1 + 30) × 10
    expect(lines[1].planned_amount).toBe(0)
    expect(lines[1].offer_id).toBe('o1')
  })
})
