import { describe, expect, it } from 'vitest'
import { formatConsumption, formatOfferDetail } from '@/lib/si-msk/offers-detail'

const costing = { mode: 'cost', waste_pct: 10, overhead_pct: 32, profit_pct: 15 }

describe('MiSKa: pozycje oferty', () => {
  const ctx = {
    kits: new Map([['k1', 'Płytki 60x60 (klej, paca 8 mm, klipsy)']]),
    products: new Map([
      [
        'p1',
        { name: 'Posadzka 60x60', cost_base_material: null, cost_aux_material: 12.39, cost_labor: 80, kit_id: 'k1' },
      ],
    ]),
  }
  const offer = {
    number: 'OF/2/2026',
    title: 'okładziny',
    buyer_name: 'HOSSA',
    net_total: 1000,
    costing,
    items: [
      {
        product_id: 'p1',
        name: 'Posadzki Beige 60x60',
        unit: 'm²',
        quantity: '10',
        unit_price: '158.18',
        discount_pct: '0',
        vat_rate: '23',
        costing: { base: '0', aux: '22', labor: '80', kit_id: null },
        match: { pct: 75, accepted: false },
      },
      {
        product_id: null,
        name: 'Płytki na ścianach Monpelli',
        unit: 'm²',
        quantity: '10,7',
        unit_price: '0',
        discount_pct: '0',
        vat_rate: '23',
        costing: null,
        match: { pct: 0, accepted: false },
      },
    ],
  }
  const out = formatOfferDetail(offer, ctx)

  it('pokazuje kalkulację, różnicę z cennikiem i pozycję do wyceny', () => {
    expect(out).toContain('Kalkulacja ceny z kosztów WŁĄCZONA')
    expect(out).toContain('1. Posadzki Beige 60x60')
    expect(out).toContain('mat. pom. 22,00 грн (bez zestawu')
    expect(out).toContain('cena 158,18 грн')
    expect(out).toContain('cennik ma teraz inne wartości (mat. pom. 12,39 грн, zestaw „Płytki 60x60')
    expect(out).toContain('dopasowanie AI z zapytania 75%, do przejrzenia')
    expect(out).toMatch(
      /2\. Płytki na ścianach Monpelli – 10,7 m² × 0,00 грн = 0,00 грн netto; BEZ POZYCJI Z CENNIKA, cena 0 – do wyceny/,
    )
  })
})

describe('MiSKa: zużycie materiałów', () => {
  const data = {
    materials: [
      {
        id: 'm1',
        name: 'Klej elastyczny',
        brand: null,
        package_qty: 25,
        unit: 'kg',
        price_net: 50,
        category: null,
        source: 'faktura' as const,
        proposal: false,
        note: null,
        sort: 1,
      },
    ],
    kits: [
      {
        id: 'k1',
        name: 'Płytki 60x60',
        unit: 'm²',
        category: null,
        note: null,
        source_url: null,
        sort: 1,
        items: [
          {
            material_id: 'm1',
            consumption: 5,
            reserve_pct: 10,
            role: 'aux' as const,
            source: 'user' as const,
            proposal: false,
            note: null,
          },
        ],
      },
    ],
  }
  it('liczy koszt zestawu ze zużycia i ceny', () => {
    const out = formatConsumption(data, 'płytki')
    expect(out).toContain('Płytki 60x60 (na 1 m²): mat. pom. 11,00 грн')
    expect(out).toContain('zużycie 5 kg/m² + zapas 10%, 2,00 грн/kg → 11,00 грн/m²')
  })
})
