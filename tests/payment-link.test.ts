import { describe, expect, it } from 'vitest'
import { amountDue, paymentPageUrl, polishAccountDigits, showPaymentLink, transferTitle, zbpQrPayload } from '@/lib/invoicing/payment-link'
import { withPaymentLine } from '@/lib/invoicing/invoice-email'

const base = {
  kind: 'VAT',
  status: 'issued',
  number: 'FV/12/2026',
  currency: 'PLN',
  gross_total: 1230,
  paid_amount: 230,
  payment_status: 'partial',
  bank_account: '61 1090 1014 0000 0712 1981 2874',
  payment_link: true,
  seller: { name: 'Firma Budowlana Kowalski i Synowie', nip: '5260250274' },
}

describe('link do płatności na fakturze', () => {
  it('pokazuje link tylko, gdy zaznaczony, jest konto i coś do zapłaty', () => {
    expect(showPaymentLink(base)).toBe(true)
    expect(showPaymentLink({ ...base, payment_link: false })).toBe(false)
    expect(showPaymentLink({ ...base, bank_account: null })).toBe(false)
    expect(showPaymentLink({ ...base, payment_status: 'paid' })).toBe(false)
    expect(showPaymentLink({ ...base, status: 'draft' })).toBe(false)
    expect(showPaymentLink({ ...base, kind: 'KOR' })).toBe(false)
  })

  it('liczy kwotę do zapłaty', () => {
    expect(amountDue(base)).toBe(1000)
    expect(amountDue({ ...base, paid_amount: 2000 })).toBe(0)
  })

  it('buduje kod QR do przelewu w standardzie ZBP', () => {
    expect(zbpQrPayload(base)).toBe('5260250274|PL|61109010140000071219812874|100000|Firma Budowlana Kowa|Faktura FV/12/2026|||')
  })

  it('kwota ponad 9 999,99 zł: pole kwoty puste', () => {
    expect(zbpQrPayload({ ...base, gross_total: 20000, paid_amount: 0 })!.split('|')[3]).toBe('')
  })

  it('bez kodu QR dla walut i zagranicznych kont', () => {
    expect(zbpQrPayload({ ...base, currency: 'EUR' })).toBeNull()
    expect(zbpQrPayload({ ...base, bank_account: 'DE89370400440532013000' })).toBeNull()
    expect(polishAccountDigits('PL61 1090 1014 0000 0712 1981 2874')).toBe('61109010140000071219812874')
  })

  it('tytuł przelewu z numerem KSeF i adres strony płatności', () => {
    expect(transferTitle({ ...base, ksef_number: '5260250274-20261202-ABC' })).toBe('Faktura FV/12/2026, KSeF 5260250274-20261202-ABC')
    expect(paymentPageUrl('https://mojasuperksiegowa.pl/', 'abc')).toBe('https://mojasuperksiegowa.pl/f/abc/zaplac')
  })

  it('dopisuje link „Zapłać” do własnego szablonu e-maila, bez dubli', () => {
    const url = 'https://x.pl/f/t/zaplac'
    expect(withPaymentLine('Treść', { link_platnosci: url })).toBe(`Treść\n\nZapłać szybko (kod QR do przelewu): ${url}`)
    expect(withPaymentLine(`Treść ${url}`, { link_platnosci: url })).toBe(`Treść ${url}`)
    expect(withPaymentLine('Treść', { link_platnosci: '' })).toBe('Treść')
  })
})
