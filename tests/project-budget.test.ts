import { describe, it, expect } from 'vitest'
import {
  budgetIcs,
  cleanBudgetLine,
  computeBudget,
  copyLines,
  forecastOf,
  linesFromOffer,
  sCurve,
  scheduleFields,
  timingOf,
  type BudgetLine,
  type CostEntry,
} from '@/lib/invoicing/project-budget-core'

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
  start_date: p.start_date ?? null,
  end_date: p.end_date ?? null,
  progress_pct: p.progress_pct ?? 0,
  responsible: p.responsible ?? null,
})
const inv = (key: string, net: number, category_id: string | null, scope_id: string | null = null): CostEntry => ({
  key,
  kind: 'invoice',
  net,
  category_id,
  scope_id,
  label: key,
})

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
    const l = cleanBudgetLine({
      name: 'Materiały',
      source: 'category',
      category_id: '11111111-1111-1111-1111-111111111111',
      scope_id: '22222222-2222-2222-2222-222222222222',
      planned_amount: '1 234,50',
      actual_manual: '5',
    })!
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
        {
          name: 'Glazura',
          unit: 'm2',
          quantity: '10',
          unit_price: '100',
          discount_pct: '10',
          vat_rate: '23',
          costing: { base: '20', aux: '0', labor: '30' },
        },
        { name: 'Sprzątanie', unit: 'szt', quantity: '1', unit_price: '200', discount_pct: '0', vat_rate: '23' },
      ],
    })
    expect(lines).toHaveLength(2)
    expect(lines[0].sale_amount).toBe(900)
    expect(lines[0].planned_amount).toBe(520) // (20 × 1,1 + 30) × 10
    expect(lines[1].planned_amount).toBe(0)
    expect(lines[1].offer_id).toBe('o1')
  })

  it('prognoza na koniec i stan terminu', () => {
    expect(forecastOf(1000, 600, 50)).toBe(1200)
    expect(forecastOf(1000, 200, 0)).toBe(1000)
    expect(forecastOf(1000, 1300, 0)).toBe(1300)
    expect(forecastOf(1000, 900, 100)).toBe(900)
    const t = '2026-12-10'
    expect(timingOf({ start_date: '2026-11-01', end_date: '2026-12-01', progress_pct: 50 }, t)).toBe('late')
    expect(timingOf({ start_date: '2026-12-01', end_date: '2026-12-31', progress_pct: 0 }, t)).toBe('active')
    expect(timingOf({ start_date: '2027-01-01', end_date: '2027-02-01' }, t)).toBe('planned')
    expect(timingOf({ start_date: '2026-11-01', end_date: '2026-12-01', progress_pct: 100 }, t)).toBe('done')
    expect(timingOf({}, t)).toBe('none')
    const b = computeBudget(
      [line({ id: 'a', source: 'category', category_id: 'C', planned_amount: 1000, progress_pct: 50 })],
      [inv('x', 600, 'C')],
      0,
      t,
    )
    expect(b.forecastCost).toBe(1200)
  })

  it('terminy: zamiana kolejności dat, zaawansowanie 0–100, tylko wysłane pola', () => {
    expect(scheduleFields({ start_date: '2027-02-01', end_date: '2027-01-01', progress_pct: '150' })).toEqual({
      start_date: '2027-01-01',
      end_date: '2027-02-01',
      progress_pct: 100,
    })
    expect(scheduleFields({ name: 'x' })).toEqual({})
  })

  it('kopiowanie budżetu: skala, przesunięcie terminów, wykonanie od zera', () => {
    const src = [
      line({
        id: 'a',
        name: 'Rozbiórka',
        planned_amount: 1000,
        start_date: '2026-01-10',
        end_date: '2026-01-20',
        progress_pct: 80,
        actual_manual: 50,
        sort_order: 0,
      }),
      line({
        id: 'b',
        name: 'Tynki',
        planned_amount: 2000,
        start_date: '2026-01-21',
        end_date: '2026-02-10',
        sort_order: 1,
      }),
    ]
    const c = copyLines(src, { scalePct: 110, startDate: '2027-03-01' })
    expect(c[0].planned_amount).toBe(1100)
    expect(c[0].start_date).toBe('2027-03-01')
    expect(c[0].end_date).toBe('2027-03-11')
    expect(c[1].start_date).toBe('2027-03-12')
    expect(c[0].progress_pct).toBe(0)
    expect(c[0].actual_manual).toBeNull()
  })

  it('krzywa S rośnie do pełnego planu, wykonanie tylko do dziś', () => {
    const rows = computeBudget(
      [line({ id: 'a', planned_amount: 1000, start_date: '2026-01-01', end_date: '2026-01-31' })],
      [],
      0,
      '2026-01-15',
    ).rows
    const pts = sCurve(rows, [{ net: 300, date: '2026-01-05' }], {}, '2026-01-15')
    expect(pts[0].plan).toBe(0)
    expect(pts[pts.length - 1].plan).toBe(1000)
    expect(pts.find(p => p.date >= '2026-01-08')?.actual).toBe(300)
    expect(pts[pts.length - 1].actual).toBeNull()
  })

  it('plik .ics z etapami z terminami', () => {
    const ics = budgetIcs('Dom, Kraków', [
      line({ id: 'a', name: 'Dach', start_date: '2027-05-01', end_date: '2027-05-03' }),
      line({ id: 'b', name: 'Bez daty' }),
    ])
    expect(ics).toContain('DTSTART;VALUE=DATE:20270501')
    expect(ics).toContain('DTEND;VALUE=DATE:20270504')
    expect(ics).toContain('SUMMARY:Dom\\, Kraków: Dach')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1)
  })
})
