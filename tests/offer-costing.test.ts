import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COSTING,
  calcCosting,
  catalogPrice,
  cleanItemCosting,
  cleanOfferCosting,
  itemPriceHistory,
  round2,
  suggestOverhead,
} from '@/lib/invoicing/costing'
import { offerFieldsFromBody } from '@/lib/invoicing/offers'
import type { CostItem } from '@/lib/reports/cost-spread'

const S = DEFAULT_COSTING

describe('kalkulacja jak w arkuszu „Zestawienie cen robocizny”', () => {
  it('poz. 1 okładziny posadzkowe: G=22, I=80 → oferta 158,18', () => {
    const r = calcCosting({ base: '0', aux: '22', labor: '80' }, S)
    expect(round2(r.material)).toBe(24.2) // H
    expect(round2(r.direct)).toBe(104.2) // J
    expect(round2(r.overhead)).toBe(33.34) // K
    expect(round2(r.cost)).toBe(137.54) // L
    expect(round2(r.profit)).toBe(20.63) // M
    expect(round2(r.price)).toBe(158.18) // N
    expect(round2(r.client_material + r.client_labor)).toBe(158.18) // O + P = N
    expect(round2(r.client_labor)).toBe(121.44) // P
  })

  it('poz. 40 cokoliki z gresu: F=8,75, G=12,1667, I=20 → 65,29', () => {
    expect(catalogPrice({ cost_base_material: 8.75, cost_aux_material: 12.1667, cost_labor: 20 }, S)).toBe(65.29)
  })

  it('narzut i zysk w pozycji wygrywają z ofertą', () => {
    const r = calcCosting({ base: '100', aux: '0', labor: '0', waste_pct: '0', profit_pct: '0' }, S)
    expect(round2(r.price)).toBe(132)
    expect(round2(r.profit)).toBe(0)
  })

  it('„Dla Andrzeja”: cena = materiał dla klienta + robocizna wpisana, zysk = cena − koszt', () => {
    const offer = { ...S, mode: 'client' as const }
    // Gdy wpisze dokładnie P z arkusza, wychodzi to samo co w kosztorysie
    const same = calcCosting({ base: '0', aux: '22', labor: '80', client_labor: '121.44' }, offer)
    expect(round2(same.price)).toBe(158.18)
    expect(round2(same.profit)).toBe(20.63)
    // Wyższa cena robocizny = większy zysk, koszt bez zmian
    const more = calcCosting({ base: '50', aux: '22', labor: '80', client_labor: '200' }, offer)
    expect(round2(more.cost)).toBe(round2(calcCosting({ base: '50', aux: '22', labor: '80' }, S).cost))
    expect(round2(more.price)).toBe(round2(72 * 1.1 * 1.32 * 1.15 + 200))
    expect(round2(more.profit)).toBe(round2(more.price - more.cost))
  })

  it('czyści dane z żądania', () => {
    expect(cleanOfferCosting(null)).toBeNull()
    expect(cleanOfferCosting({ waste_pct: '12,5', overhead_pct: -1, mode: 'x' })).toEqual({
      waste_pct: 12.5,
      overhead_pct: 32,
      profit_pct: 15,
      mode: 'cost',
    })
    expect(cleanItemCosting({ base: '1,5', aux: 'abc', labor: -5, profit_pct: '' })).toEqual({
      base: '1.5',
      aux: '0',
      labor: '0',
      waste_pct: null,
      profit_pct: null,
      overhead_pct: null,
      client_labor: null,
      kit_id: null,
    })
  })

  it('serwer liczy cenę pozycji z kalkulacji, a bez kalkulacji usuwa składniki', () => {
    const items = [
      {
        name: 'Płytki',
        unit: 'm²',
        quantity: '10',
        unit_price: '1',
        discount_pct: '0',
        vat_rate: '23',
        costing: { base: '0', aux: '22', labor: '80' },
      },
    ]
    const withCosting = offerFieldsFromBody({
      items,
      costing: { waste_pct: 10, overhead_pct: 32, profit_pct: 15 },
    }) as Record<string, unknown>
    expect((withCosting.items as { unit_price: string }[])[0].unit_price).toBe('158.18')
    expect(withCosting.net_total).toBe(1581.8)
    const without = offerFieldsFromBody({ items, costing: null }) as Record<string, unknown>
    expect((without.items as { costing?: unknown; unit_price: string }[])[0]).not.toHaveProperty('costing')
    expect((without.items as { unit_price: string }[])[0].unit_price).toBe('1')
  })
})

describe('koszty stałe z modułu kosztów', () => {
  const item = (
    net: number,
    start: string,
    project: string | null,
    mode: 'one_time' | 'monthly' | 'spread' = 'one_time',
    months = 1,
  ): CostItem => ({
    invoice_id: start + net,
    invoice_number: null,
    seller_name: null,
    date: start,
    start,
    net,
    category_id: null,
    project_id: project,
    spread: { mode, months, source: 'default' },
  })
  it('koszty bez projektu / koszty projektów z ostatnich pełnych miesięcy', () => {
    const s = suggestOverhead(
      [
        item(3200, '2026-05-10', null),
        item(10000, '2026-06-01', 'p1'),
        item(1200, '2026-01-01', null, 'spread', 12),
        item(999, '2026-11-02', null),
      ],
      '2026-11',
      6,
    )
    expect(s.from).toBe('2026-05')
    expect(s.to).toBe('2026-10')
    expect(s.overhead).toBe(3200 + 600) // 6 z 12 rat polisy
    expect(s.direct).toBe(10000)
    expect(s.pct).toBe(38)
  })
  it('bez kosztów projektów brak propozycji', () => {
    expect(suggestOverhead([item(100, '2026-10-01', null)], '2026-11').pct).toBeNull()
  })
})

describe('historia cen pozycji w ofertach', () => {
  const P = 'p1'
  const offer = (id: string, number: string, status: string, aux: number, labor: number, extra = {}) => ({
    id,
    number,
    status,
    issue_date: '2026-11-0' + id,
    items: [
      { product_id: P, unit_price: '100', costing: { base: '5', aux: String(aux), labor: String(labor), ...extra } },
    ],
  })
  it('ostatnio użyte, ostatnio zaakceptowane i średnia z 3 ostatnich ofert', () => {
    const offers = [
      offer('5', 'OF/5', 'draft', 30, 100),
      offer('4', 'OF/4', 'accepted', 24, 90, { profit_pct: '20' }),
      offer('3', 'OF/3', 'sent', 21, 80),
      offer('2', 'OF/2', 'accepted', 10, 10),
    ]
    const h = itemPriceHistory(offers, [P, 'brak'])[P]
    expect(h.last?.offer_number).toBe('OF/5')
    expect(h.accepted).toMatchObject({ offer_number: 'OF/4', aux: 24, labor: 90, profit_pct: 20, waste_pct: null })
    expect(h.avg3).toEqual({ count: 3, aux: 25, labor: 90 })
    expect(itemPriceHistory(offers, ['brak']).brak).toEqual({ last: null, accepted: null, avg3: null })
  })
  it('pomija bieżącą ofertę', () => {
    const h = itemPriceHistory(
      [offer('5', 'OF/5', 'accepted', 30, 100), offer('4', 'OF/4', 'accepted', 24, 90)],
      [P],
      '5',
    )[P]
    expect(h.last?.offer_number).toBe('OF/4')
    expect(h.avg3?.count).toBe(1)
  })
  it('koszty stałe w pozycji wygrywają z ofertą', () => {
    expect(
      round2(calcCosting({ base: '0', aux: '0', labor: '100', overhead_pct: '0', profit_pct: '0' }, S).price),
    ).toBe(100)
  })
})
