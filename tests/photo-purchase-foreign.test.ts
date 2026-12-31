import { describe, expect, it } from 'vitest'
import {
  PurchaseAi,
  buildPurchaseXml,
  parseAmount,
  rateCode,
  toPurchaseReading,
} from '@/lib/documents/photo-purchase-core'
import { parseFaXml } from '@/lib/ksef/fa-xml'

/** Odpowiedzi AI (JSON jak z modelu) dla faktur zagranicznych: DE (hotel, 7% i 19%), CZ (materiały, 21%, DIČ), EN (oprogramowanie, reverse charge). */
const read = (json: unknown) =>
  toPurchaseReading(PurchaseAi.parse(json), {
    ourNip: '5272000000',
    categories: ['Hotele i noclegi', 'Materiały budowlane', 'Oprogramowanie'],
  })

describe('faktury zagraniczne ze zdjęcia', () => {
  it('DE: hotel z MwSt 7% i 19% – obcy VAT w koszcie, kwota brutto w EUR, numer USt-IdNr.', () => {
    const r = read({
      doc_kind: 'invoice',
      number: '2026-11873',
      issue_date: '2026-12-03',
      seller_name: 'Hotel Am Markt GmbH',
      seller_nip: null,
      seller_country: 'DE',
      seller_vat_id: 'DE 287 654 321',
      buyer_nip: '5272000000',
      payment_method: 'card',
      paid: true,
      prices: 'net',
      currency: 'EUR',
      category: 'Hotele i noclegi',
      items: [
        { name: 'Übernachtung Einzelzimmer', quantity: 2, unit_price: 92.52, vat_rate: 7, value: 185.04 },
        { name: 'Frühstück', quantity: 2, unit_price: 15.13, vat_rate: 19, value: 30.26 },
        { name: 'Parkplatz', quantity: 2, unit_price: 10.08, vat_rate: 19, value: 20.16 },
      ],
      net_total: 235.46,
      vat_total: 22.53,
      gross_total: 257.99,
      confidence: 0.95,
    })
    expect(r.foreign).toBe(true)
    expect(r.lines).toHaveLength(3)
    expect(r.lines.every(l => l.rate === 'np' && l.vat === 0)).toBe(true)
    expect([r.net, r.vat, r.gross]).toEqual([257.99, 0, 257.99])
    expect(r.currency).toBe('EUR')
    expect(r.sellerNip).toBeNull()
    expect(r.sellerVatId).toBe('DE287654321')
    expect(r.category).toBe('Hotele i noclegi')
    expect(r.note).toMatch(/ПДВ іншої країни є витратою/)
    const fa = parseFaXml(buildPurchaseXml(r, { name: 'Budmax', nip: '5272000000' }))!
    expect(fa.seller.idOther).toBe('DE287654321')
    expect(fa.lines.map(l => l.rate)).toEqual(['np', 'np', 'np'])
  })

  it('CZ: kwoty w zapisie czeskim, DIČ z 10 cyframi nie staje się polskim NIP-em', () => {
    const r = read({
      number: 'FV-2026/0412',
      issue_date: '2026-11-28',
      seller_name: 'Stavebniny Novák s.r.o.',
      seller_nip: '1234567890',
      seller_vat_id: 'CZ1234567890',
      prices: 'net',
      currency: 'CZK',
      items: [
        {
          name: 'Sádrokartonová deska 12,5 mm',
          unit: 'ks',
          quantity: '40',
          unit_price: '250,00',
          vat_rate: '21 %',
          value: '10.000,00',
        },
      ],
      net_total: '10.000,00',
      vat_total: '2.100,00',
      gross_total: '12.100,00',
      confidence: 0.9,
    })
    expect(r.sellerCountry).toBe('CZ')
    expect(r.sellerNip).toBeNull()
    expect(r.sellerVatId).toBe('CZ1234567890')
    expect(r.lines[0]).toMatchObject({ quantity: 40, rate: 'np', gross: 12100, vat: 0 })
    expect(r.gross).toBe(12100)
  })

  it('EN: reverse charge (import usług) – bez VAT, uwaga o ПДВ od usług nierezydenta', () => {
    const r = read({
      number: 'INV-77812',
      issue_date: '2026-12-01',
      seller_name: 'Cloudsoft Ltd',
      seller_country: 'IE',
      seller_vat_id: 'IE6388047V',
      reverse_charge: true,
      prices: 'net',
      currency: 'USD',
      items: [
        {
          name: 'Annual subscription – Pro plan',
          quantity: 1,
          unit_price: '$1,234.56',
          vat_rate: 0,
          value: '$1,234.56',
        },
      ],
      net_total: 1234.56,
      vat_total: 0,
      gross_total: '1,234.56',
      confidence: 0.97,
    })
    expect(r.reverseCharge).toBe(true)
    expect([r.net, r.vat, r.gross]).toEqual([1234.56, 0, 1234.56])
    expect(r.currency).toBe('USD')
    expect(r.note).toMatch(/послуги нерезидента/)
  })

  it('ukraińska faktura: stawka 20% i kod ЄДРПОУ; polska jest zagraniczna', () => {
    const r = read({
      seller_nip: '41001236',
      seller_country: 'UA',
      prices: 'net',
      currency: 'UAH',
      items: [{ name: 'Клей', quantity: 1, vat_rate: 20, value: 100 }],
      gross_total: 120,
    })
    expect(r.foreign).toBe(false)
    expect(r.sellerNip).toBe('41001236')
    expect(r.lines[0]).toMatchObject({ rate: '20', vat: 20 })
    const pl = read({
      seller_country: 'PL',
      seller_vat_id: 'PL5260250274',
      prices: 'net',
      currency: 'PLN',
      items: [{ name: 'Klej', quantity: 1, vat_rate: 23, value: 100 }],
      gross_total: 123,
    })
    expect(pl.foreign).toBe(true)
    expect(pl.lines[0]).toMatchObject({ rate: 'np', vat: 0, gross: 123 })
  })

  it('kwoty w każdym zapisie i stawka „np”', () => {
    expect(parseAmount('1 005,29 zł')).toBe(1005.29)
    expect(parseAmount('1.234,56 €')).toBe(1234.56)
    expect(parseAmount('$1,234.56')).toBe(1234.56)
    expect(parseAmount('12 100 Kč')).toBe(12100)
    expect(parseAmount('1,250')).toBe(1.25)
    expect(parseAmount('1.250.000')).toBe(1250000)
    expect(parseAmount('0,5')).toBe(0.5)
    expect(parseAmount(42)).toBe(42)
    expect(rateCode('np')).toBe('np')
    expect(rateCode('RC')).toBe('np')
  })
})
