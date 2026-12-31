import { describe, expect, it } from 'vitest'
import {
  book,
  consumption,
  convert,
  margin,
  recipeCost,
  saleTotals,
  suggestedPrice,
  type Ingredient,
  type Recipe,
} from '@/lib/recipes/core'
import { moduleForPath } from '@/lib/modules'

const ing = (x: Partial<Ingredient>): Ingredient => ({
  item_id: null,
  recipe_id: null,
  name: 'składnik',
  qty: 1,
  unit: 'g',
  waste: 0,
  price: null,
  price_unit: null,
  pack_qty: null,
  pack_unit: null,
  ...x,
})
const recipe = (x: Partial<Recipe>): Recipe => ({
  id: 'r',
  name: 'Danie',
  category: null,
  yield_qty: 1,
  yield_unit: 'porcja',
  sale_price: 32.4,
  vat_rate: '8',
  target: 30,
  ingredients: [],
  notes: null,
  active: true,
  ...x,
})
const items = [
  { id: 'maka', name: 'Mąka', unit: 'kg', price: 4, stock: 10 },
  { id: 'smietana', name: 'Śmietana 500 ml', unit: 'szt', price: 6, stock: 5 },
  { id: 'sol', name: 'Sól', unit: 'KG', price: null, stock: 1 },
]
// Sos: 2 l z 4 śmietan po 500 ml
const sos = recipe({
  id: 'sos',
  yield_qty: 2,
  yield_unit: 'l',
  sale_price: null,
  ingredients: [ing({ item_id: 'smietana', qty: 2, unit: 'l', pack_qty: 500, pack_unit: 'ml' })],
})

describe('receptury', () => {
  it('jednostki: ta sama miara się przelicza, różne nie', () => {
    expect([
      convert(250, 'g', 'kg'),
      convert(2, 'l', 'ml'),
      convert(1, 'szt.', 'szt'),
      convert(5, 'dag', 'KG'),
    ]).toEqual([0.25, 2000, 1, 0.05])
    expect([convert(1, 'g', 'ml'), convert(1, 'szt.', 'kg')]).toEqual([null, null])
  })
  it('koszt porcji: magazyn, ubytek, opakowanie, półprodukt i cena ręczna', () => {
    const r = recipe({
      yield_qty: 10,
      ingredients: [
        ing({ item_id: 'maka', qty: 1, unit: 'kg', waste: 20 }), // 1,25 kg × 4 = 5
        ing({ recipe_id: 'sos', qty: 500, unit: 'ml' }), // 0,5 l × 12/l = 6
        ing({ name: 'Zioła', qty: 100, unit: 'g', price: 90, price_unit: 'kg' }), // 9
      ],
    })
    // sos: 4 szt. × 6 = 24 za 2 l
    const c = recipeCost(r, book(items, [sos, r]))
    expect(c.total).toBeCloseTo(20)
    expect(c.perUnit).toBeCloseTo(2)
    expect(c.problems).toEqual([])
  })
  it('braki są nazwane, a pętla nie zawiesza liczenia', () => {
    const r = recipe({
      ingredients: [
        ing({ name: 'Sól', item_id: 'sol', qty: 5 }),
        ing({ name: 'Śmietana', item_id: 'smietana', qty: 100, unit: 'ml' }),
        ing({ name: 'Usunięty', item_id: 'nie-ma', qty: 1 }),
        ing({ name: 'Sam w sobie', recipe_id: 'r', qty: 1, unit: 'porcja' }),
      ],
    })
    const b = book(items, [r])
    expect(recipeCost(r, b).problems.map(p => p.problem)).toEqual(['price', 'unit', 'missing', 'loop'])
    expect([...consumption(r, 2, b)]).toEqual([['sol', 0.01]])
  })
  it('zużycie na sprzedaż: przez półprodukt, w jednostkach magazynu', () => {
    const r = recipe({
      yield_qty: 4,
      ingredients: [
        ing({ item_id: 'maka', qty: 400, unit: 'g' }),
        ing({ recipe_id: 'sos', qty: 1, unit: 'l' }),
        ing({ item_id: 'smietana', qty: 1, unit: 'szt.' }),
      ],
    })
    const used = consumption(r, 8, book(items, [sos, r]))
    expect(used.get('maka')).toBeCloseTo(0.8)
    expect(used.get('smietana')).toBeCloseTo(6)
  })
  it('food cost liczy się od ceny netto; podpowiedź ceny trafia w cel', () => {
    expect(margin(9, 32.4, '8')).toEqual({ foodCost: 30, profit: 21 })
    expect(margin(9, null, '8')).toBeNull()
    expect(suggestedPrice(9, 30, '8')).toBe(32.4)
    expect(saleTotals([{ recipe_id: 'r', name: 'Danie', portions: 10, price: 32.4, vat_rate: '8', cost: 9 }])).toEqual({
      portions: 10,
      net: 300,
      cost: 90,
      foodCost: 30,
    })
  })
  it('ekran należy do modułu', () => expect(moduleForPath('/receptury')).toBe('recipes'))
})
