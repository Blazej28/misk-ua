import { describe, expect, it } from 'vitest'
import { docBase, docModule } from '@/lib/invoicing/offers'
import { moduleForPath, MODULE_KEYS } from '@/lib/modules'
import {
  DOC_KINDS,
  DOC_KIND_LABEL,
  DOC_STATUS_LABEL,
  OFFER_STATUS_LABEL,
  docBuyerKey,
  docKindOf,
  mergeSourceDocs,
  offerNumber,
  sourceDocsNote,
  type Offer,
} from '@/lib/invoicing/offers'
import { sourceDocIds } from '@/lib/invoicing/offer-store'

const item = (name: string, quantity: string, unit_price = '10', vat_rate = '23') => ({
  name,
  unit: 'szt.',
  quantity,
  unit_price,
  discount_pct: '0',
  vat_rate,
})
const wz = (number: string, items: ReturnType<typeof item>[], extra: Partial<Offer> = {}) =>
  ({
    id: number,
    number,
    title: null,
    doc_kind: 'delivery',
    buyer_nip: '527-000-00-00',
    buyer_name: 'ABC',
    currency: 'PLN',
    items,
    invoice_id: null,
    ...extra,
  }) as unknown as Offer

describe('видаткова накладна', () => {
  it('numeracja WZ osobna od ofert, zakładki oferty i WZ', () => {
    expect(offerNumber(12, 2026, 'delivery')).toBe('ВН/12/2026')
    expect(offerNumber(3, 2026)).toBe('OF/3/2026')
    expect(DOC_KINDS).toEqual(['offer', 'delivery'])
    expect(docKindOf('delivery')).toBe('delivery')
    expect(docKindOf('x')).toBe('offer')
    expect(DOC_KIND_LABEL.delivery.one).toBe('Видаткова накладна')
    for (const k of DOC_KINDS)
      expect(Object.keys(DOC_STATUS_LABEL[k]).sort()).toEqual(Object.keys(OFFER_STATUS_LABEL).sort())
  })

  it('видаткові накладні – окремий модуль з власною адресою', () => {
    expect(docBase('delivery')).toBe('/invoices/wz')
    expect(docBase('offer')).toBe('/invoices/offers')
    expect(docModule('delivery')).toBe('wz')
    expect(docModule('offer')).toBe('offers')
    expect(MODULE_KEYS).toContain('wz')
    expect(moduleForPath('/invoices/wz')).toBe('wz')
    expect(moduleForPath('/invoices/wz/abc/druk')).toBe('wz')
    expect(moduleForPath('/invoices/offers/abc')).toBe('offers')
    expect(moduleForPath('/invoices/wz-od-dostawcow')).not.toBe('wz')
  })

  it('faktura z kilku WZ: te same pozycje łączą się, inne zostają osobno', () => {
    const r = mergeSourceDocs([
      wz('WZ/1/2026', [item('Cement', '2'), item('Piasek', '1', '5')]),
      wz('WZ/2/2026', [item('cement ', '3'), item('Cement', '1', '11')]),
    ])
    expect(r.error).toBeNull()
    expect(r.items.map(i => [i.name, i.quantity, i.unit_price])).toEqual([
      ['Cement', '5', '10'],
      ['Piasek', '1', '5'],
      ['Cement', '1', '11'],
    ])
  })

  it('różni odbiorcy albo waluty: błąd; zafakturowane WZ: ostrzeżenie', () => {
    expect(mergeSourceDocs([wz('WZ/1/2026', []), wz('WZ/2/2026', [], { buyer_nip: '1111111111' })]).error).toMatch(
      /різних покупців/,
    )
    expect(mergeSourceDocs([wz('WZ/1/2026', []), wz('WZ/2/2026', [], { currency: 'EUR' })]).error).toMatch(
      /різних валютах/,
    )
    expect(mergeSourceDocs([wz('WZ/1/2026', [], { invoice_id: 'x' })]).alreadyInvoiced).toEqual(['WZ/1/2026'])
    expect(docBuyerKey({ buyer_nip: null, buyer_name: ' Jan  Kowalski ' })).toBe('jan kowalski')
  })

  it('uwagi faktury', () => {
    expect(sourceDocsNote([wz('ВН/1/2026', [])])).toBe('Згідно з видатковою накладною № ВН/1/2026')
    expect(sourceDocsNote([wz('ВН/1/2026', []), wz('ВН/2/2026', [])])).toBe(
      'Згідно з видатковими накладними № ВН/1/2026, ВН/2/2026',
    )
    expect(sourceDocsNote([{ number: 'OF/1/2026', title: 'Remont', doc_kind: 'offer' }])).toBe(
      'Згідно з комерційною пропозицією № OF/1/2026 (Remont)',
    )
  })

  it('identyfikatory dokumentów z żądania', () => {
    const a = '0b6f3a2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
    expect(sourceDocIds([a, a, 'x', 5])).toEqual([a])
    expect(sourceDocIds(`${a},zzz`)).toEqual([a])
    expect(sourceDocIds(null)).toEqual([])
  })
})
