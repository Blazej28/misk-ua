import { describe, it, expect } from 'vitest'
import {
  allocate,
  expensesByCategory,
  invoicesInGroup,
  overheadForYear,
  projectProfitability,
  resolveSpread,
  suggestSpread,
  type CostItem,
} from '@/lib/reports/cost-spread'

const cats = [
  { id: 'ub', name: 'Ubezpieczenia', color: 'red' },
  { id: 'bi', name: 'Najem biura', color: 'blue' },
  { id: 'ma', name: 'Materiały i towary', color: 'green' },
]
const item = (p: Partial<CostItem> & { net: number; date: string }): CostItem => ({
  invoice_id: p.invoice_id ?? Math.random().toString(36),
  invoice_number: null,
  seller_name: null,
  start: p.start ?? p.date,
  category_id: null,
  project_id: null,
  spread: { mode: 'one_time', months: 1, source: 'default' },
  ...p,
})

describe('wartości domyślne rozłożenia', () => {
  it('polisy i ubezpieczenia: 12 miesięcy, biuro i media: stały miesięczny, reszta jednorazowo', () => {
    expect(suggestSpread('Ubezpieczenia')).toEqual({ mode: 'spread', months: 12 })
    expect(suggestSpread('Polisa OC auta')).toEqual({ mode: 'spread', months: 12 })
    expect(suggestSpread('Najem i leasing').mode).toBe('monthly')
    expect(suggestSpread('Biuro i oprogramowanie').mode).toBe('monthly')
    expect(suggestSpread('Księgowość i usługi prawne').mode).toBe('monthly')
    expect(suggestSpread('Materiały i towary').mode).toBe('one_time')
    expect(suggestSpread(null).mode).toBe('one_time')
  })

  it('faktura wygrywa z kategorią, kategoria z nazwą', () => {
    expect(resolveSpread({ mode: 'spread', months: 6 }, { mode: 'monthly', name: 'X' })).toMatchObject({
      mode: 'spread',
      months: 6,
      source: 'invoice',
    })
    expect(resolveSpread(null, { mode: 'monthly', name: 'Ubezpieczenia' })).toMatchObject({
      mode: 'monthly',
      source: 'category',
    })
    expect(resolveSpread({ mode: null }, { name: 'Ubezpieczenia' })).toMatchObject({
      mode: 'spread',
      months: 12,
      source: 'default',
    })
    expect(resolveSpread({ mode: 'spread', months: 999 }, null).months).toBe(60)
  })
})

describe('allocate', () => {
  it('dzieli na N miesięcy, grosze w ostatnim, przez przełom roku', () => {
    const a = allocate(1000, '2026-07', { mode: 'spread', months: 12 })
    expect(a).toHaveLength(12)
    expect(a[0]).toEqual({ month: '2026-07', amount: 83.33 })
    expect(a[11].month).toBe('2027-06')
    expect(a.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(1000, 2)
  })
  it('jednorazowy i miesięczny: cały koszt w miesiącu faktury', () => {
    expect(allocate(500, '2026-03', { mode: 'monthly', months: 1 })).toEqual([{ month: '2026-03', amount: 500 }])
  })
})

describe('zestawienia', () => {
  const items = [
    item({
      net: 1200,
      date: '2025-07-01',
      category_id: 'ub',
      spread: { mode: 'spread', months: 12, source: 'default' },
    }),
    item({
      net: 3000,
      date: '2026-01-05',
      category_id: 'bi',
      spread: { mode: 'monthly', months: 1, source: 'default' },
    }),
    item({
      net: 3000,
      date: '2026-02-05',
      category_id: 'bi',
      spread: { mode: 'monthly', months: 1, source: 'default' },
    }),
    item({ net: 600, date: '2026-02-10', category_id: 'ma' }),
    item({ net: 5000, date: '2026-03-10', category_id: 'ma', project_id: 'p1' }),
  ]

  it('wydatki według kategorii w okresie, od największej, z podziałem na projekty i ogólne', () => {
    const e = expensesByCategory(items, cats, '2026-01-01', '2026-12-31')
    expect(e.total).toBe(11600)
    expect(e.rows[0]).toMatchObject({ id: 'bi', net: 6000, overhead: 6000 })
    expect(e.rows.find(r => r.id === 'ma')).toMatchObject({ net: 5600, project: 5000, overhead: 600 })
    expect(e.rows.find(r => r.id === 'ub')).toBeUndefined()
  })

  it('koszty ogólne: polisa z lipca 2025 daje po 100 zł w styczniu–czerwcu 2026, projekt się nie liczy', () => {
    const o = overheadForYear(items, cats, 2026, '2026-12')
    expect(o.months[0]).toMatchObject({ month: '2026-01', fixed: 3100, oneTime: 0 })
    expect(o.months[1]).toMatchObject({ fixed: 3100, oneTime: 600 })
    expect(o.months[6].total).toBe(0)
    expect(o.total).toBe(600 + 6000 + 600)
    expect(o.avgMonthly).toBe(600)
    expect(o.categories.find(c => c.id === 'ub')?.year).toBe(600)
  })

  it('średnia z miesięcy, które minęły, w bieżącym roku', () => {
    const o = overheadForYear(items, cats, 2026, '2026-02')
    expect(o.elapsedMonths).toBe(2)
    expect(o.avgElapsed).toBe((3100 + 3700) / 2)
  })

  it('opłacalność projektu: przychód - koszt, marża %', () => {
    const p = projectProfitability(
      [
        { id: 'p1', name: 'Biurowiec', status: 'active', buyer_name: null, start_date: null, end_date: null },
        { id: 'p2', name: 'Pusty', status: 'active', buyer_name: null, start_date: null, end_date: null },
      ],
      [
        { project_id: 'p1', net: 8000 },
        { project_id: 'p1', net: 2000 },
      ],
      items,
    )
    expect(p.rows[0]).toMatchObject({
      id: 'p1',
      revenue: 10000,
      costs: 5000,
      margin: 5000,
      marginPct: 50,
      revenueCount: 2,
      costCount: 1,
    })
    expect(p.rows[1]).toMatchObject({ id: 'p2', margin: 0, marginPct: null })
    expect(p.totals).toMatchObject({ revenue: 10000, costs: 5000, margin: 5000, marginPct: 50 })
  })

  it('kolejność projektów: w trakcie na górze, w grupie alfabetycznie (polskie litery)', () => {
    const mk = (id: string, name: string, status: string) => ({
      id,
      name,
      status,
      buyer_name: null,
      start_date: null,
      end_date: null,
    })
    const p = projectProfitability(
      [
        mk('a', 'Żerań', 'active'),
        mk('b', 'Almar', 'finished'),
        mk('c', 'Łódź', 'active'),
        mk('d', 'invest', 'active'),
        mk('e', 'Bemowo', 'settled'),
      ],
      [],
      [],
    )
    expect(p.rows.map(r => r.id)).toEqual(['d', 'c', 'a', 'b', 'e'])
  })
})

describe('faktury wiersza zestawienia', () => {
  const base = (p: Partial<CostItem> & { invoice_id: string; net: number; date: string }): CostItem => ({
    invoice_number: p.invoice_id.toUpperCase(),
    seller_name: 'Hurtownia',
    start: p.date,
    category_id: null,
    project_id: null,
    spread: { mode: 'one_time', months: 1, source: 'default' },
    ...p,
  })
  const items = [
    base({ invoice_id: 'a', net: 100, date: '2026-03-01', category_id: 'ma' }),
    base({ invoice_id: 'b', net: 50, date: '2026-04-01', category_id: null, project_id: 'p1' }),
    // faktura podzielona: dwie pozycje bez kategorii (projekt i ogólne), jedna z kategorią
    base({ invoice_id: 'c', net: 30, date: '2026-05-01', category_id: null, project_id: 'p1', split: true }),
    base({ invoice_id: 'c', net: 20, date: '2026-05-01', category_id: null, split: true }),
    base({ invoice_id: 'c', net: 70, date: '2026-05-01', category_id: 'ma', split: true }),
    base({ invoice_id: 'd', net: 999, date: '2025-12-31', category_id: null }),
  ]

  it('„Bez kategorii”: jedna pozycja na fakturę, tylko pasujące pozycje, w okresie', () => {
    const r = invoicesInGroup(items, { field: 'category', key: 'none', from: '2026-01-01', to: '2026-12-31' })
    expect(r.rows.map(x => x.invoice_id)).toEqual(['c', 'b'])
    expect(r.rows[0]).toMatchObject({ net: 50, lines: 2, split: true, overhead: true, project_ids: ['p1'] })
    expect(r.total).toBe(100)
  })

  it('tylko projekty albo tylko koszty ogólne', () => {
    expect(
      invoicesInGroup(items, { field: 'category', key: 'none', from: '2026-01-01', to: '2026-12-31', part: 'project' })
        .total,
    ).toBe(80)
    expect(
      invoicesInGroup(items, { field: 'category', key: 'none', from: '2026-01-01', to: '2026-12-31', part: 'overhead' })
        .rows,
    ).toHaveLength(1)
  })

  it('liczba faktur w zestawieniu to faktury, nie pozycje', () => {
    const e = expensesByCategory(items, cats, '2026-01-01', '2026-12-31')
    expect(e.rows.find(r => r.id === 'none')?.count).toBe(2)
    expect(e.rows.find(r => r.id === 'ma')?.count).toBe(2)
  })
})
