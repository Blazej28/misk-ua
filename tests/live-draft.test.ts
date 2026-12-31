import { describe, expect, it } from 'vitest'
import { canLiveEdit, commonName, editedNotes, mergeItems, recalcDraft } from '@/lib/invoicing/live-draft'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'

const item = (p: Partial<SalesInvoiceItem>): SalesInvoiceItem => ({
  name: 'X',
  unit: 'godz.',
  quantity: 1,
  unit_price: 0,
  discount_pct: 0,
  vat_rate: '8',
  ...p,
})

describe('edycja szkicu na podglądzie', () => {
  it('tylko szkic zwykłej faktury', () => {
    expect(canLiveEdit({ status: 'draft', kind: 'VAT' })).toBe(true)
    expect(canLiveEdit({ status: 'draft', kind: 'KOR' })).toBe(false)
    expect(canLiveEdit({ status: 'issued', kind: 'VAT' })).toBe(false)
  })

  it('wspólna nazwa łączonych pozycji', () => {
    expect(commonName(['Roboczogodziny – Dmytro Strutynskyi', 'Roboczogodziny – Stepan Strutynskyi'])).toBe(
      'Roboczogodziny',
    )
    expect(commonName(['Montaż', 'Montaż'])).toBe('Montaż')
    expect(commonName(['Okna', 'Drzwi'])).toBe('Okna + Drzwi')
  })

  it('ta sama cena: ilości się sumują', () => {
    const r = mergeItems(
      [
        item({ name: 'Roboczogodziny – A', quantity: 289, unit_price: 55 }),
        item({ name: 'Roboczogodziny – B', quantity: '289', unit_price: '55.00' }),
      ],
      [0, 1],
    )
    expect('items' in r && r.items).toEqual([
      expect.objectContaining({ name: 'Roboczogodziny', quantity: 578, unit_price: 55, unit: 'godz.' }),
    ])
  })

  it('różne ceny: 1 kpl. z sumą wartości, w miejscu pierwszej', () => {
    const r = mergeItems(
      [
        item({ name: 'Inne' }),
        item({ name: 'Okna', quantity: 2, unit_price: 100 }),
        item({ name: 'Drzwi', quantity: 1, unit_price: 50, discount_pct: 10 }),
      ],
      [2, 1],
    )
    if (!('items' in r)) throw new Error(r.error)
    expect(r.items).toHaveLength(2)
    expect(r.items[1]).toEqual(
      expect.objectContaining({ name: 'Okna + Drzwi', unit: 'компл.', quantity: 1, unit_price: 245, discount_pct: 0 }),
    )
  })

  it('różne stawki VAT nie łączą się', () => {
    expect(mergeItems([item({ vat_rate: '8' }), item({ vat_rate: '23' })], [0, 1])).toHaveProperty('error')
    expect(mergeItems([item({})], [0])).toHaveProperty('error')
  })

  it('sumy przeliczają się od razu', () => {
    const inv = { currency: 'PLN', calc_from: 'net', exchange_rate: null } as unknown as SalesInvoice
    const r = recalcDraft(inv, [item({ quantity: 289, unit_price: '55,00' }), item({ quantity: 289, unit_price: 55 })])
    expect(r.invoice.net_total).toBe(31790)
    expect(r.invoice.vat_total).toBe(2543.2)
    expect(r.invoice.gross_total).toBe(34333.2)
    expect(r.items[0].gross).toBe(17166.6)
  })

  it('uwagi: wewnętrzna notatka aplikacji zostaje', () => {
    const internal = 'Faktura wystawiona poza aplikacją, przepisana ze zdjęcia.'
    expect(editedNotes(`Stare uwagi\n${internal}`, 'Nowe')).toBe(`Nowe\n${internal}`)
    expect(editedNotes('Stare', '  ')).toBeNull()
  })
})
