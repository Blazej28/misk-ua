import { describe, expect, it } from 'vitest'
import { bdoRegistryUrl, normalizeBdo } from '@/lib/invoicing/bdo'
import { buildFa3Xml } from '@/lib/invoicing/fa3-xml'

describe('numer BDO', () => {
  it('czyści i uzupełnia zerami', () => {
    expect(normalizeBdo(' 000673271 ')).toEqual({ value: '000673271' })
    expect(normalizeBdo('673271')).toEqual({ value: '000673271' })
    expect(normalizeBdo('')).toEqual({ value: null })
    expect(normalizeBdo(null)).toEqual({ value: null })
    expect(normalizeBdo('BDO123').error).toBeTruthy()
    expect(normalizeBdo('1234567890').error).toBeTruthy()
  })
  it('link do rejestru z NIP', () => {
    expect(bdoRegistryUrl('604-022-65-58')).toBe('https://rejestr-bdo.mos.gov.pl/Registry/Index?queryString=6040226558')
  })
})

describe('BDO w XML FA(3)', () => {
  const inv = {
    kind: 'VAT',
    number: 'FV 1/11/2026',
    issue_date: '2026-11-23',
    sale_date: '2026-11-23',
    payment_method: 'transfer',
    currency: 'PLN',
    calc_from: 'net' as const,
    seller: {
      name: 'Fachowcy sp. z o.o.',
      nip: '6040226558',
      address: 'Potokowa 2',
      postal_code: '80-283',
      city: 'Gdańsk',
      bdo: '000673271',
    },
    buyer_id_type: 'NIP' as const,
    buyer_nip: '5260250274',
    buyer_name: 'Klient',
    gross_total: 123,
    vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }],
    notes: 'Projekt: Budowa',
  }
  const items = [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '23', net: 100, vat: 23, gross: 123 }]

  it('dodaje Stopka/Rejestry/BDO po informacjach', () => {
    const xml = buildFa3Xml(inv, items)
    expect(xml).toContain(
      '<Stopka><Informacje><StopkaFaktury>Projekt: Budowa</StopkaFaktury></Informacje><Rejestry><BDO>000673271</BDO></Rejestry></Stopka>',
    )
  })
  it('bez uwag i bez BDO nie ma stopki', () => {
    const xml = buildFa3Xml({ ...inv, notes: null, seller: { ...inv.seller, bdo: null } }, items)
    expect(xml).not.toContain('<Stopka>')
  })
  it('pomija błędny numer BDO', () => {
    const xml = buildFa3Xml({ ...inv, notes: null, seller: { ...inv.seller, bdo: '12' } }, items)
    expect(xml).not.toContain('<BDO>')
  })
})
