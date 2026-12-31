import { describe, it, expect } from 'vitest'
import {
  buildFa3Xml,
  buyerKey,
  checkFa3Invoice,
  NIP_CHANGE_ERROR,
  type Fa3Invoice,
  type Fa3Item,
} from '@/lib/invoicing/fa3-xml'

const kor = {
  kind: 'KOR',
  number: 'FK/1/2026',
  issue_date: '2026-12-04',
  sale_date: '2026-11-20',
  payment_method: 'transfer',
  currency: 'PLN',
  calc_from: 'net',
  seller: { nip: '5260250274', name: 'Sprzedawca', address: 'ul. A 1', postal_code: '00-001', city: 'Warszawa' },
  buyer_id_type: 'NIP',
  buyer_nip: '5252248481',
  buyer_name: 'Nabywca Sp. z o.o.',
  buyer_address: 'ul. Nowa 5',
  buyer_postal_code: '00-950',
  buyer_city: 'Warszawa',
  gross_total: 0,
  vat_breakdown: [],
  correction_reason: 'Pomyłka w nazwie lub adresie nabywcy',
  corrected_number: 'FV/7/2026',
  corrected_issue_date: '2026-11-20',
  corrected_ksef_number: '5260250274-20261120-ABCDEF123456-AB',
} as unknown as Fa3Invoice

const before = {
  buyer_id_type: 'NIP',
  buyer_nip: '5252248481',
  buyer_name: 'Nabywca',
  buyer_address: 'ul. Stara 1',
  buyer_postal_code: '00-001',
  buyer_city: 'Kraków',
} as const

const item = {
  name: 'Usługa',
  unit: 'szt.',
  quantity: 1,
  unit_price: 100,
  net: 100,
  vat: 23,
  gross: 123,
  vat_rate: '23',
  is_before: true,
} as unknown as Fa3Item

describe('korekta danych nabywcy (Podmiot2K)', () => {
  it('zmiana nazwy i adresu: Podmiot2K z danymi z faktury korygowanej, po DaneFaKorygowanej', () => {
    const xml = buildFa3Xml({ ...kor, corrected_buyer: { ...before } }, [item])
    expect(xml).toContain(
      '<Podmiot2K><DaneIdentyfikacyjne><NIP>5252248481</NIP><Nazwa>Nabywca</Nazwa></DaneIdentyfikacyjne><Adres><KodKraju>PL</KodKraju><AdresL1>ul. Stara 1</AdresL1><AdresL2>00-001 Kraków</AdresL2></Adres></Podmiot2K>',
    )
    expect(xml.indexOf('</DaneFaKorygowanej>')).toBeLessThan(xml.indexOf('<Podmiot2K>'))
    expect(xml).toContain('<Nazwa>Nabywca Sp. z o.o.</Nazwa>')
    expect(checkFa3Invoice({ ...kor, corrected_buyer: { ...before } }, [item])).toEqual([])
  })

  it('bez zmiany danych nabywcy nie ma Podmiot2K', () => {
    const same = {
      ...before,
      buyer_name: kor.buyer_name,
      buyer_address: kor.buyer_address,
      buyer_postal_code: kor.buyer_postal_code,
      buyer_city: kor.buyer_city,
    }
    expect(buildFa3Xml({ ...kor, corrected_buyer: same }, [item])).not.toContain('Podmiot2K')
    expect(buildFa3Xml(kor, [item])).not.toContain('Podmiot2K')
  })

  it('zmiana NIP nabywcy w korekcie jest blokowana', () => {
    const errors = checkFa3Invoice({ ...kor, corrected_buyer: { ...before, buyer_nip: '1234563218' } }, [item])
    expect(errors).toContain(NIP_CHANGE_ERROR)
    expect(buyerKey({ buyer_id_type: 'NIP', buyer_nip: '525-224-84-81' })).toBe(
      buyerKey({ buyer_id_type: 'NIP', buyer_nip: '5252248481' }),
    )
  })
})
