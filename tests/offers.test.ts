import { describe, it, expect } from 'vitest'
import { cleanOfferItems, offerFieldsFromBody, offerNumber, parsePriceLine } from '@/lib/invoicing/offers'
import { moduleForPath } from '@/lib/modules'

describe('oferty i cennik usług', () => {
  it('liczy sumy z pozycji i pomija puste wiersze', () => {
    const r = offerFieldsFromBody({
      items: [
        { name: 'Układanie płytek', unit: 'm²', quantity: '10', unit_price: '120', discount_pct: '0', vat_rate: '8' },
        { name: '  ', unit: 'szt.', quantity: '1', unit_price: '5', vat_rate: '23' },
        { name: 'Montaż WC', unit: 'szt.', quantity: '1', unit_price: '450,00', discount_pct: '10', vat_rate: '23' },
      ],
    })
    if ('error' in r) throw new Error(String(r.error))
    expect((r.items as unknown[]).length).toBe(2)
    expect(Number(r.net_total)).toBe(1605)
    expect(Number(r.vat_total)).toBe(189.15)
    expect(Number(r.gross_total)).toBe(1794.15)
  })

  it('odrzuca złą stawkę VAT, ujemną cenę i zły status', () => {
    expect(cleanOfferItems([{ name: 'X', unit_price: '1', vat_rate: '17' }])).toHaveProperty('error')
    expect(cleanOfferItems([{ name: 'X', unit_price: '-1', vat_rate: '23' }])).toHaveProperty('error')
    expect(offerFieldsFromBody({ status: 'paid' })).toHaveProperty('error')
  })

  it('numeruje OF/n/rok', () => {
    expect(offerNumber(7, 2026)).toBe('OF/7/2026')
  })

  it('czyta wiersze wklejone z Excela i z notatek', () => {
    expect(parsePriceLine('Malowanie dwukrotne\tm²\t18,50\t8\tMalowanie')).toEqual({
      name: 'Malowanie dwukrotne',
      unit: 'm²',
      net_price: '18.50',
      vat_rate: '8',
      category: 'Malowanie',
    })
    expect(parsePriceLine('Montaż WC; szt.; 450 zł')).toMatchObject({ name: 'Montaż WC', net_price: '450', vat_rate: '' })
    expect(parsePriceLine('sam tekst')).toBeNull()
  })

  it('strony ofert należą do modułu „Oferty”, cennik jest zawsze dostępny', () => {
    expect(moduleForPath('/invoices/offers/123/druk')).toBe('offers')
    expect(moduleForPath('/invoices/price-list')).toBeNull()
  })
})
