import { describe, expect, it } from 'vitest'
import { amountDue, nbuQrPayload, paymentPageUrl, showPaymentLink, transferTitle, uaIban } from '@/lib/invoicing/payment-link'
import { withPaymentLine } from '@/lib/invoicing/invoice-email'

const base = {
  kind: 'VAT',
  status: 'issued',
  number: 'FV/12/2026',
  currency: 'UAH',
  gross_total: 1230,
  paid_amount: 230,
  payment_status: 'partial',
  bank_account: 'UA21 3223 1300 0002 6007 2335 6600 1',
  payment_link: true,
  seller: { name: 'ТОВ «Кобзар Буд»', nip: '41001236' },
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

  const decode = (url: string) => Buffer.from(url.replace('https://qr.bank.gov.ua/', ''), 'base64url').toString('utf8')

  it('buduje kod QR do przelewu wg zasad НБУ (wersja 002)', () => {
    const url = nbuQrPayload(base)!
    expect(url).toMatch(/^https:\/\/qr\.bank\.gov\.ua\/[A-Za-z0-9_-]+$/)
    expect(decode(url).split('\n')).toEqual([
      'BCD', '002', '1', 'UCT', '', 'ТОВ «Кобзар Буд»', 'UA213223130000026007233566001', 'UAH1000', '41001236', '', '', 'Рахунок FV/12/2026', '', '',
    ])
  })

  it('kwota z kopiejkami ma dwie cyfry po kropce', () => {
    expect(decode(nbuQrPayload({ ...base, gross_total: 20000.5, paid_amount: 0 })!)).toContain('\nUAH20000.50\n')
  })

  it('bez kodu QR dla walut, obcych i błędnych kont', () => {
    expect(nbuQrPayload({ ...base, currency: 'PLN' })).toBeNull()
    expect(nbuQrPayload({ ...base, bank_account: 'DE89370400440532013000' })).toBeNull()
    expect(nbuQrPayload({ ...base, bank_account: 'UA213223130000026007233566002' })).toBeNull()
    expect(uaIban('UA21 3223 1300 0002 6007 2335 6600 1')).toBe('UA213223130000026007233566001')
  })

  it('tytuł przelewu z numerem KSeF i adres strony płatności', () => {
    expect(transferTitle({ ...base, ksef_number: '5260250274-20261202-ABC' })).toBe('Рахунок FV/12/2026, KSeF 5260250274-20261202-ABC')
    expect(paymentPageUrl('https://mojasuperksiegowa.pl/', 'abc')).toBe('https://mojasuperksiegowa.pl/f/abc/zaplac')
  })

  it('dopisuje link „Zapłać” do własnego szablonu e-maila, bez dubli', () => {
    const url = 'https://x.pl/f/t/zaplac'
    expect(withPaymentLine('Treść', { link_platnosci: url })).toBe(`Treść\n\nZapłać szybko (kod QR do przelewu): ${url}`)
    expect(withPaymentLine(`Treść ${url}`, { link_platnosci: url })).toBe(`Treść ${url}`)
    expect(withPaymentLine('Treść', { link_platnosci: '' })).toBe('Treść')
  })
})
