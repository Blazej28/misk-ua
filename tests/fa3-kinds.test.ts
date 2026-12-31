import { describe, it, expect } from 'vitest'
import { buildFa3Xml, checkFa3Invoice, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'

const base = {
  number: 'FV/1/2026',
  issue_date: '2026-11-23',
  payment_method: 'transfer',
  currency: 'PLN',
  calc_from: 'net',
  seller: { nip: '5260250274', name: 'Sprzedawca', address: 'ul. A 1', postal_code: '00-001', city: 'Warszawa' },
  buyer_id_type: 'NIP',
  buyer_nip: '5252248481',
  buyer_name: 'Nabywca',
} as unknown as Fa3Invoice

const item = (rate: string, net: number, vat: number): Fa3Item =>
  ({
    name: 'Towar',
    unit: 'szt.',
    quantity: 1,
    unit_price: net,
    net,
    vat,
    gross: net + vat,
    vat_rate: rate,
    is_before: false,
  }) as unknown as Fa3Item

describe('rodzaje faktur FA(3)', () => {
  it('marża, uproszczona, kasowa i samofakturowanie', () => {
    const m = {
      ...base,
      kind: 'VAT',
      margin_procedure: 'used',
      cash_method: true,
      self_billing: true,
      gross_total: 100,
      vat_breakdown: [{ rate: 'marza', net: 100, vat: 0, gross: 100 }],
    } as Fa3Invoice
    const xm = buildFa3Xml(m, [item('marza', 100, 0)])
    expect(xm).toContain('<P_13_11>100.00</P_13_11>')
    expect(xm).toContain('<P_PMarzy>1</P_PMarzy><P_PMarzy_3_1>1</P_PMarzy_3_1>')
    expect(xm).toContain('<P_16>1</P_16><P_17>1</P_17>')
    expect(xm).not.toContain('<P_12>marza')
    expect(checkFa3Invoice({ ...m, margin_procedure: null } as Fa3Invoice, [item('marza', 100, 0)])).toContain(
      'Wybierz rodzaj procedury marży',
    )
    const u = {
      ...base,
      kind: 'UPR',
      gross_total: 123,
      vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }],
    } as Fa3Invoice
    const xu = buildFa3Xml(u, [item('23', 100, 23)])
    expect(xu).toContain('<RodzajFaktury>UPR</RodzajFaktury>')
    expect(checkFa3Invoice({ ...u, gross_total: 500 } as Fa3Invoice, [item('23', 100, 23)]).join()).toContain('450')
  })
})
