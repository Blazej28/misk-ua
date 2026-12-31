import { describe, expect, it } from 'vitest'
import {
  cleanKit,
  cleanMaterial,
  kitCost,
  kitItemCost,
  materialUnitPrice,
  type CostingMaterial,
} from '@/lib/invoicing/materials'
import { parseLabor } from '@/lib/invoicing/labor-ai'
import { cleanItemCosting } from '@/lib/invoicing/costing'

const mat = (id: string, package_qty: number, price_net: number, proposal = false): CostingMaterial => ({
  id,
  name: id,
  brand: null,
  package_qty,
  unit: 'kg',
  price_net,
  category: null,
  source: proposal ? 'ai' : 'kalkulator',
  proposal,
  note: null,
  sort: 0,
})

describe('zużycie materiałów', () => {
  it('koszt składnika jak w Kalkulatorze (cena / opakowanie · zużycie · (1 + zapas))', () => {
    // Grunt 10 l za 44 zł, 0,1 l/m², zapas 10% → 0,484 zł/m² (arkusz GLAZURA, G21)
    expect(kitItemCost({ consumption: 0.1, reserve_pct: 10 }, mat('g', 10, 44))).toBeCloseTo(0.484, 6)
    // Silikon 0,31 l za 29,50 zł, 0,016 l, zapas 10% → 1,6748 (G22)
    expect(kitItemCost({ consumption: 0.016, reserve_pct: 10 }, mat('s', 0.31, 29.5))).toBeCloseTo(1.67484, 4)
    expect(materialUnitPrice(mat('x', 0, 10))).toBe(0)
  })

  it('zestaw dzieli koszty na materiał pomocniczy i podstawowy, liczy propozycje i braki', () => {
    const materials = [mat('g', 10, 44), mat('k', 25, 28.5, true), mat('p', 3.12, 31), mat('z', 1, 0)]
    const c = kitCost(
      {
        items: [
          {
            material_id: 'g',
            consumption: 0.1,
            reserve_pct: 10,
            role: 'aux',
            source: 'kalkulator',
            proposal: false,
            note: null,
          },
          {
            material_id: 'k',
            consumption: 3.8,
            reserve_pct: 10,
            role: 'aux',
            source: 'kalkulator',
            proposal: false,
            note: null,
          },
          {
            material_id: 'p',
            consumption: 2,
            reserve_pct: 10,
            role: 'base',
            source: 'producent',
            proposal: true,
            note: null,
          },
          {
            material_id: 'z',
            consumption: 1,
            reserve_pct: 0,
            role: 'aux',
            source: 'user',
            proposal: false,
            note: null,
          },
        ],
      },
      materials,
    )
    expect(c.aux).toBeCloseTo(0.484 + 4.7652, 3)
    expect(c.base).toBeCloseTo((31 / 3.12) * 2 * 1.1, 3)
    expect(c.proposals).toBe(2)
    expect(c.missing).toBe(1)
  })

  it('walidacja materiału i zestawu', () => {
    expect('error' in cleanMaterial({ name: 'Klej', package_qty: '0', price_net: '10' })).toBe(true)
    const m = cleanMaterial({
      name: ' Klej ',
      package_qty: '25',
      price_net: '28,5',
      unit: 'kg',
      source: 'ai',
      proposal: true,
    })
    expect('row' in m && m.row).toMatchObject({
      name: 'Klej',
      package_qty: 25,
      price_net: 28.5,
      source: 'ai',
      proposal: true,
    })
    expect('error' in cleanKit({ name: 'X', items: [{ material_id: 'obcy', consumption: 1 }] }, new Set(['a']))).toBe(
      true,
    )
    const k = cleanKit(
      {
        name: 'Płytki',
        items: [{ material_id: 'a', consumption: '2,6', reserve_pct: '', role: 'base' }, { material_id: '' }],
      },
      new Set(['a']),
    )
    expect('items' in k && k.items).toEqual([
      {
        material_id: 'a',
        consumption: 2.6,
        reserve_pct: 10,
        role: 'base',
        source: 'user',
        proposal: false,
        note: null,
      },
    ])
  })

  it('pozycja oferty zachowuje wybrany zestaw', () => {
    const id = '0b6a1c1e-1111-4a4a-9b9b-123456789abc'
    expect(cleanItemCosting({ base: '1', aux: '2', labor: '3', kit_id: id })?.kit_id).toBe(id)
    expect(cleanItemCosting({ base: '1', kit_id: 'zły' })?.kit_id).toBeNull()
  })
})

describe('propozycje robocizny AI', () => {
  it('przyjmuje tylko znane pozycje i poprawne kwoty', () => {
    const out = parseLabor(
      'tekst {"items":[{"id":"a","labor":120.456,"note":"90–150 zł/m²"},{"id":"b","labor":-5},{"id":"obcy","labor":10}]}',
      new Set(['a', 'b']),
    )
    expect(out).toEqual([{ id: 'a', labor: 120.46, note: 'Propozycja AI: 90–150 zł/m². Sprawdź.' }])
    expect(parseLabor('brak json', new Set(['a']))).toEqual([])
  })
})
