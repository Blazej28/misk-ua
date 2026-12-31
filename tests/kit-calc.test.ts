import { describe, expect, it } from 'vitest'
import { kitCalc } from '@/lib/invoicing/kit-calc'
import { kitLaborProposal } from '@/lib/invoicing/kit-labor'
import type { CostingMaterial } from '@/lib/invoicing/materials'

const mat = (id: string, package_qty: number, price_net: number, unit = 'szt.'): CostingMaterial =>
  ({
    id,
    name: id,
    brand: null,
    package_qty,
    unit,
    price_net,
    category: null,
    source: 'user',
    proposal: false,
    note: null,
    sort: 0,
  }) as CostingMaterial

describe('kitCalc', () => {
  it('liczy ilości z zapasem, pełne opakowania i koszt', () => {
    const mats = new Map([
      ['plyta', mat('plyta', 3, 60, 'm²')],
      ['wkret', mat('wkret', 1000, 50)],
    ])
    const kit = {
      items: [
        {
          material_id: 'plyta',
          consumption: 2,
          reserve_pct: 10,
          role: 'base' as const,
          source: 'user' as const,
          proposal: false,
          note: null,
        },
        {
          material_id: 'wkret',
          consumption: 30,
          reserve_pct: 0,
          role: 'aux' as const,
          source: 'user' as const,
          proposal: true,
          note: null,
        },
      ],
    }
    const r = kitCalc(kit, mats, 10)
    expect(r.lines[0].need).toBe(22)
    expect(r.lines[0].packages).toBe(8)
    expect(r.lines[0].cost).toBe(440)
    expect(r.lines[0].cost_packages).toBe(480)
    expect(r.lines[1].packages).toBe(1)
    expect(r.lines[1].proposal).toBe(true)
    expect(r.cost).toBe(455)
  })
  it('zero przy pustej ilości', () => {
    expect(kitCalc({ items: [] }, new Map(), NaN).amount).toBe(0)
  })
})

describe('kitLaborProposal', () => {
  it('rozpoznaje systemy Rigips', () => {
    expect(kitLaborProposal('Ściana działowa Rigips 3.40.01: CW 50, 1 × 12,5 mm obustronnie, wełna 50 mm')?.labor).toBe(
      60,
    )
    expect(kitLaborProposal('Ściana działowa Rigips 3.40.05: CW 75, 2 × 12,5 mm obustronnie, wełna 50 mm')?.labor).toBe(
      80,
    )
    expect(kitLaborProposal('Sufit podwieszany Rigips 4.05.24: ruszt dwupoziomowy CD 60, 2 × 12,5 mm')?.labor).toBe(90)
    expect(kitLaborProposal('Płytki 60x60', 'Płytki')).toBeNull()
  })
})
