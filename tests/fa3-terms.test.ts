import { describe, it, expect } from 'vitest'
import { buildFa3Xml, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'

const inv: Fa3Invoice = {
  kind: 'VAT',
  number: 'FV/1/2026',
  issue_date: '2026-12-01',
  payment_method: 'transfer',
  due_date: '2026-12-15',
  currency: 'PLN',
  calc_from: 'net',
  seller: {
    name: 'Firma',
    nip: '7712928529',
    address: 'Ulica 1',
    postal_code: '00-001',
    city: 'Łódź',
    country: 'PL',
    eori: 'PL7712928529',
  },
  buyer_id_type: 'NIP',
  buyer_nip: '7712600740',
  buyer_name: 'Nabywca',
  buyer_address: 'Inna 2',
  buyer_country: 'PL',
  gross_total: 123,
  vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }],
}
const items: Fa3Item[] = [
  { name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '23', net: 100, vat: 23, gross: 123 },
]

describe('FA(3): umowa, zamówienie, EORI', () => {
  it('bez danych nie ma WarunkiTransakcji ani NrEORI nabywcy', () => {
    const x = buildFa3Xml({ ...inv, seller: { ...inv.seller, eori: null } }, items)
    expect(x).not.toContain('WarunkiTransakcji')
    expect(x).not.toContain('NrEORI')
  })
  it('umowa i zamówienie po płatności, EORI przed danymi identyfikacyjnymi', () => {
    const x = buildFa3Xml(
      { ...inv, contract_number: 'U/5', contract_date: '2026-11-01', order_number: 'Z-9', buyer_eori: 'DE1234' },
      items,
    )
    expect(x).toContain(
      '<WarunkiTransakcji><Umowy><DataUmowy>2026-11-01</DataUmowy><NrUmowy>U/5</NrUmowy></Umowy><Zamowienia><NrZamowienia>Z-9</NrZamowienia></Zamowienia></WarunkiTransakcji>',
    )
    expect(x.indexOf('</Platnosc>')).toBeLessThan(x.indexOf('<WarunkiTransakcji>'))
    expect(x).toContain('<Podmiot1><NrEORI>PL7712928529</NrEORI><DaneIdentyfikacyjne>')
    expect(x).toContain('<Podmiot2><NrEORI>DE1234</NrEORI><DaneIdentyfikacyjne>')
  })
})
