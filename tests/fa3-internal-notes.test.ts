import { describe, it, expect } from 'vitest'
import { buildFa3Xml, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'
import { customerNotes } from '@/lib/invoicing/internal-notes'

const PHOTO = 'Faktura wystawiona poza aplikacją, przepisana ze zdjęcia.'
const inv: Fa3Invoice = {
  kind: 'VAT',
  number: '521/2026',
  issue_date: '2026-12-01',
  payment_method: 'transfer',
  due_date: '2026-12-15',
  currency: 'PLN',
  calc_from: 'net',
  seller: { name: 'Firma', nip: '7712928529', address: 'Ulica 1', postal_code: '00-001', city: 'Łódź', country: 'PL' },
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

describe('Wewnętrzne notatki nie idą do KSeF', () => {
  it('notatka „przepisana ze zdjęcia” nie trafia do stopki FA(3)', () => {
    const x = buildFa3Xml({ ...inv, notes: PHOTO }, items)
    expect(x).not.toContain('przepisana ze zdjęcia')
    expect(x).not.toContain('StopkaFaktury')
  })
  it('zwykłe uwagi zostają, wewnętrzna notatka jest z nich wycięta', () => {
    expect(customerNotes(`${PHOTO}\nTermin realizacji 6 tygodni`)).toBe('Termin realizacji 6 tygodni')
    const x = buildFa3Xml({ ...inv, notes: 'Termin realizacji 6 tygodni' }, items)
    expect(x).toContain('<StopkaFaktury>Termin realizacji 6 tygodni</StopkaFaktury>')
  })
})
