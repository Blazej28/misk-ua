import { describe, it, expect } from 'vitest'
import { buildFa3Xml, checkFa3Invoice, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'
import { cleanThirdParties, cleanInternalId, thirdPartyErrors } from '@/lib/invoicing/third-parties'

const inv: Fa3Invoice = {
  kind: 'VAT',
  number: 'FV/1/2026',
  issue_date: '2026-12-01',
  payment_method: 'transfer',
  due_date: '2026-12-15',
  currency: 'PLN',
  calc_from: 'net',
  seller: { name: 'Firma', nip: '7712928529', address: 'Ulica 1', postal_code: '00-001', city: 'Łódź', country: 'PL' },
  buyer_id_type: 'NIP',
  buyer_nip: '7712600740',
  buyer_name: 'Gmina',
  buyer_address: 'Rynek 1',
  buyer_country: 'PL',
  gross_total: 123,
  vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }],
}
const items: Fa3Item[] = [
  { name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '23', net: 100, vat: 23, gross: 123 },
]

describe('FA(3): podmiot trzeci (Podmiot3)', () => {
  it('bez podmiotów: brak Podmiot3, JST i GV = 2', () => {
    const x = buildFa3Xml(inv, items)
    expect(x).not.toContain('Podmiot3')
    expect(x).toContain('<JST>2</JST><GV>2</GV>')
  })

  it('JST – odbiorca: Podmiot3 po Podmiot2, JST = 1', () => {
    const third_parties = cleanThirdParties([
      {
        role: '8',
        id_type: 'NIP',
        nip: '771-292-85-29',
        name: 'Szkoła Podstawowa nr 1',
        address: 'Szkolna 2',
        postal_code: '00-002',
        city: 'Łódź',
        email: 'sp1@gmina.pl',
      },
    ])
    const x = buildFa3Xml({ ...inv, third_parties }, items)
    expect(x).toContain(
      '<JST>1</JST><GV>2</GV></Podmiot2><Podmiot3><DaneIdentyfikacyjne><NIP>7712928529</NIP><Nazwa>Szkoła Podstawowa nr 1</Nazwa></DaneIdentyfikacyjne>',
    )
    expect(x).toContain('<DaneKontaktowe><Email>sp1@gmina.pl</Email></DaneKontaktowe><Rola>8</Rola></Podmiot3><Fa>')
  })

  it('grupa VAT, identyfikator wewnętrzny, inna rola, dodatkowy nabywca z udziałem', () => {
    const third_parties = cleanThirdParties([
      { role: '10', id_type: 'IDWEW', nip: '7712928529-1', name: 'Członek' },
      { role: 'other', role_other: 'Zarządca nieruchomości', id_type: 'NONE', name: 'Zarządca' },
      { role: '4', id_type: 'UE', eu_code: 'de', tax_id: '123 456 789', name: 'Käufer', share: '50,5' },
    ])
    expect(third_parties[0].nip).toBe('7712928529-00001')
    const x = buildFa3Xml({ ...inv, third_parties }, items)
    expect(x).toContain('<GV>1</GV>')
    expect(x).toContain('<IDWew>7712928529-00001</IDWew>')
    expect(x).toContain(
      '<BrakID>1</BrakID><Nazwa>Zarządca</Nazwa></DaneIdentyfikacyjne><RolaInna>1</RolaInna><OpisRoli>Zarządca nieruchomości</OpisRoli>',
    )
    expect(x).toContain('<KodUE>DE</KodUE><NrVatUE>123456789</NrVatUE>')
    expect(x).toContain('<Rola>4</Rola><Udzial>50.5</Udzial>')
    expect(checkFa3Invoice({ ...inv, third_parties }, items)).toEqual([])
  })

  it('puste wiersze z formularza są pomijane', () => {
    expect(cleanThirdParties([{ role: '2', id_type: 'NIP', country: 'PL' }, null, 'x'])).toEqual([])
    expect(cleanThirdParties('nie lista')).toEqual([])
  })

  it('walidacja: zły NIP, brak nazwy, brak opisu roli, zły identyfikator wewnętrzny', () => {
    const list = cleanThirdParties([
      { role: '2', id_type: 'NIP', nip: '1234567890', name: 'A' },
      { role: 'other', id_type: 'NIP', nip: '7712928529' },
      { role: '2', id_type: 'IDWEW', nip: '123', name: 'C' },
    ])
    const e = thirdPartyErrors(list)
    expect(e).toContain('Podmiot trzeci 1: код ЄДРПОУ, РНОКПП або ІПН неправильний')
    expect(e).toContain('Podmiot trzeci 2: podaj nazwę')
    expect(e).toContain('Podmiot trzeci 2: opisz rolę')
    expect(e.some(m => m.startsWith('Podmiot trzeci 3: identyfikator wewnętrzny'))).toBe(true)
    expect(cleanInternalId('7712928529/00012')).toBe('7712928529-00012')
  })
})
