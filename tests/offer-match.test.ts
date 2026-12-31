import { describe, expect, it } from 'vitest'
import { cleanMatch, matchTone, normalizePhrase, synonymIndex, synonymsByProduct } from '@/lib/invoicing/offer-match'
import { toInquiryReading } from '@/lib/invoicing/offer-ai'
import { cleanOfferItems } from '@/lib/invoicing/offers'

const catalog = [
  {
    id: 'u1',
    name: 'Wykonanie okładzin posadzkowych z płytki 120x60',
    kind: 'service',
    unit: 'm²',
    net_price: 158.18,
    vat_rate: '23',
    currency: 'PLN',
    pkwiu: null,
    gtu: null,
    active: true,
    cost_base_material: 0,
    cost_aux_material: 22,
    cost_labor: 80,
  },
  {
    id: 'u2',
    name: 'Cokoliki wpuszczane h=8cm',
    kind: 'service',
    unit: 'mb',
    net_price: 50.68,
    vat_rate: '23',
    currency: 'PLN',
    pkwiu: null,
    gtu: null,
    active: true,
  },
  {
    id: 'u3',
    name: 'Cokoliki wpuszczane',
    kind: 'service',
    unit: 'mb',
    net_price: 58.27,
    vat_rate: '23',
    currency: 'PLN',
    pkwiu: null,
    gtu: null,
    active: true,
  },
] as never

const ai = (items: unknown[]) =>
  ({ is_inquiry: true, title: null, buyer: null, items, notes: null, missing: null, confidence: 0.8 }) as never

describe('oferta z zapytania: dopasowanie do cennika', () => {
  it('normalizuje sformułowania', () => {
    expect(normalizePhrase('  Płytki  GRES, 60×60 – łazienka! ')).toBe('plytki gres 60 60 lazienka')
    expect(matchTone(90)).toBe('good')
    expect(matchTone(70)).toBe('mid')
    expect(matchTone(40)).toBe('bad')
  })

  it('treść punktu z zapytania zostaje, parametry i kalkulacja z cennika, trafność i alternatywy', () => {
    const r = toInquiryReading(
      ai([
        {
          catalog: 'P1',
          source_text: 'Posadzka z gresu 120x60 na korytarzach',
          match_pct: 0.92,
          alternatives: [{ catalog: 'P1' }],
          name: 'posadzka',
          unit: 'm2',
          quantity: 40,
          note: null,
        },
        {
          catalog: 'P2',
          source_text: 'Cokół z płytek wys. 10 cm',
          match_pct: 70,
          alternatives: [
            { catalog: 'P3', match_pct: 65 },
            { catalog: 'P3', match_pct: 60 },
          ],
          name: 'cokół',
          unit: 'mb',
          quantity: 12,
          note: null,
        },
        {
          catalog: null,
          source_text: 'Montaż balustrad',
          match_pct: null,
          alternatives: [],
          name: 'balustrady',
          unit: 'mb',
          quantity: 5,
          note: null,
        },
      ]),
      catalog,
      null,
      { costing: { waste_pct: 10, overhead_pct: 32, profit_pct: 15, mode: 'cost' } },
    )
    expect(r.items[0]).toMatchObject({
      product_id: 'u1',
      name: 'Posadzka z gresu 120x60 na korytarzach',
      unit: 'm²',
      unit_price: '158.18',
    })
    expect(r.items[0].costing).toMatchObject({ aux: '22', labor: '80' })
    expect(r.items[0].match).toMatchObject({ product_id: 'u1', pct: 92, alternatives: [], accepted: false })
    expect(r.items[1].match?.alternatives).toEqual([{ product_id: 'u3', name: 'Cokoliki wpuszczane', pct: 65 }])
    expect(r.items[2]).toMatchObject({ product_id: null, name: 'Montaż balustrad', unit_price: '0' })
    expect(r.items[2].match).toMatchObject({ product_id: null, pct: 0, accepted: false })
    expect(r.costing).toMatchObject({ profit_pct: 15 })
  })

  it('zapamiętane sformułowanie wygrywa z wyborem AI i jest od razu zaakceptowane', () => {
    const syn = synonymIndex([{ product_id: 'u3', phrase: 'Cokół z płytek wys. 10 cm' }])
    const r = toInquiryReading(
      ai([
        {
          catalog: 'P2',
          source_text: 'cokół z płytek, wys 10 cm',
          match_pct: 60,
          alternatives: [],
          name: 'x',
          unit: 'mb',
          quantity: 1,
          note: null,
        },
      ]),
      catalog,
      null,
      { synonyms: syn },
    )
    expect(r.items[0]).toMatchObject({ product_id: 'u3', name: 'cokół z płytek, wys 10 cm' })
    expect(r.items[0].match).toMatchObject({ product_id: 'u3', pct: 100, accepted: true, remembered: true })
    expect(
      synonymsByProduct([
        { product_id: 'u3', phrase: 'a' },
        { product_id: 'u3', phrase: 'a' },
        { product_id: 'u3', phrase: 'b' },
      ]).get('u3'),
    ).toEqual(['a', 'b'])
  })

  it('dopasowanie zapisuje się w pozycji oferty', () => {
    const items = cleanOfferItems([
      {
        name: 'Cokół',
        unit: 'mb',
        quantity: '1',
        unit_price: '10',
        discount_pct: '0',
        vat_rate: '23',
        match: {
          source_text: 'Cokół',
          product_id: 'u2',
          product_name: 'C',
          pct: 150,
          alternatives: [{ product_id: 'u3', name: 'D', pct: '40' }, { name: 'bez id' }],
          accepted: 1,
        },
      },
    ])
    expect(Array.isArray(items) && items[0].match).toEqual({
      source_text: 'Cokół',
      product_id: 'u2',
      product_name: 'C',
      pct: 100,
      alternatives: [{ product_id: 'u3', name: 'D', pct: 40 }],
      accepted: true,
    })
    expect(cleanMatch({ product_id: 'x' })).toBeNull()
  })
})
