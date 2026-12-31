import { describe, expect, it } from 'vitest'
import { accountForPayment, isValidAccount } from '@/lib/invoicing/validators'
import { accountId, checkAccount } from '@/lib/bank/accounts'
import { faSummary } from '@/lib/jpk/fa-summary'
import { compareKsefBooks } from '@/lib/gl/ksef-diff'
import { buildPurchaseXml, makeLine, rateCode, toPurchaseReading } from '@/lib/documents/photo-purchase-core'

const IBAN = 'UA213223130000026007233566001'

describe('hrywna jako waluta krajowa', () => {
  it('rachunek do zapłaty podatku zachowuje „UA” (MISK-FUNC-115)', () => {
    expect(isValidAccount(IBAN)).toBe(true)
    const saved = accountForPayment(IBAN)!
    expect(saved.replace(/\s/g, '')).toBe(IBAN)
    expect(accountForPayment(saved)).toBe(saved)
    expect(accountForPayment(' ')).toBeNull()
    expect(accountId(saved)).toBe(IBAN)
    expect(checkAccount(saved)).toMatchObject({ number: IBAN, valid: true, problem: null })
  })

  it('zakup w hrywnach: stawki 20/14/7% trafiają do sum bez kursu', () => {
    const reading = toPurchaseReading({
      is_purchase: true,
      doc_kind: 'invoice',
      number: '15',
      seller_name: 'ТОВ Тест',
      seller_country: 'UA',
      prices: 'net',
      currency: 'UAH',
      items: [
        { name: 'Клей', quantity: 1, vat_rate: 20, value: 1000 },
        { name: 'Ліки', quantity: 1, vat_rate: 7, value: 100 },
        { name: 'Зерно', quantity: 1, vat_rate: '14%', value: 200 },
      ],
      gross_total: 1535,
      confidence: 1,
    } as never)
    expect(reading.lines.map(l => l.rate)).toEqual(['20', '7', '14'])
    const sum = faSummary(buildPurchaseXml(reading, { name: 'ТОВ Кобзар', nip: '41001236' }))!
    expect(sum.currency).toBe('UAH')
    const totals = Object.values(sum.groups).reduce((t, g) => ({ net: t.net + g.net, vat: t.vat + g.vat }), {
      net: 0,
      vat: 0,
    })
    expect(totals).toEqual({ net: 1300, vat: 235 })
  })

  it('sprzedaż bez ПДВ nie wpada do stawki 20%', () => {
    const line = makeLine({ name: 'Послуга', rate: 'bez', value: 500, prices: 'net' })!
    const xml = buildPurchaseXml(
      { ...toPurchaseReading({ items: [], confidence: 1 } as never), lines: [line], currency: 'UAH' },
      { name: 'A', nip: null },
    )
    expect(xml).toContain('<P_13_7>500.00</P_13_7>')
    expect(xml).not.toContain('P_14_1')
    expect(rateCode('без ПДВ')).toBe('zw')
  })

  it('złoty jest walutą obcą, hrywna nie', () => {
    const entry = { source_key: 'sale:1', doc_number: '1', doc_date: '2026-11-02', lines: [] } as never
    const doc = (currency: string) => [{ source_key: 'sale:1', currency, exchange_rate: null }] as never
    expect(compareKsefBooks([entry], [], doc('PLN'))[0].kind).toBe('currency')
    expect(compareKsefBooks([entry], [], doc('UAH'))[0].kind).toBe('missing')
  })
})
