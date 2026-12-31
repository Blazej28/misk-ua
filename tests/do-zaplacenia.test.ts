import { describe, expect, it } from 'vitest'
import { byDueDate, copyFields, isToPay, transferFor } from '@/lib/invoicing/to-pay-core'

const ACC = 'UA213223130000026007233566001'
const decode = (url: string | null) =>
  Buffer.from(String(url).replace('https://qr.bank.gov.ua/', ''), 'base64url').toString('utf8').split('\n')
const xml = (o: { pay?: string } = {}) =>
  `<Faktura><Podmiot1><DaneIdentyfikacyjne><NIP>14360570</NIP><Nazwa>Hurtownia</Nazwa></DaneIdentyfikacyjne></Podmiot1><Fa><KodWaluty>UAH</KodWaluty><P_1>2026-12-02</P_1><P_2>FV/1</P_2><P_15>123.00</P_15><Adnotacje><P_18A>2</P_18A></Adnotacje><RodzajFaktury>VAT</RodzajFaktury><FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Farba</P_7></FaWiersz><Platnosc>${o.pay ?? `<RachunekBankowy><NrRB>${ACC}</NrRB></RachunekBankowy>`}</Platnosc></Fa></Faktura>`
const row = {
  invoice_number: 'FV/1',
  ksef_number: 'FOTO-abc',
  origin: 'photo',
  seller_name: 'Hurtownia',
  seller_nip: '14360570',
  gross_amount: 123,
  paid_amount: null,
  currency: 'UAH',
  xml_content: xml(),
}

describe('Do zapłacenia: kod QR przelewu', () => {
  it('ma odbiorcę, IBAN, kwotę, kod i tytuł (zasady НБУ)', () => {
    const t = transferFor(row)
    expect(t.ksef).toBeNull()
    expect(decode(t.qr).slice(5, 9)).toEqual(['Hurtownia', ACC, 'UAH123', '14360570'])
    expect(decode(t.qr)[11]).toBe('Рахунок FV/1')
    expect(t.lines).toEqual(['Farba'])
  })
  it('po częściowej zapłacie kod jest na resztę', () => {
    expect(decode(transferFor({ ...row, paid_amount: 100 }).qr)[7]).toBe('UAH23')
  })
  it('bez kodu, z powodem: brak konta, brak kodu, waluta, konto zagraniczne, faktor, brak pliku', () => {
    const why = (o: Partial<typeof row> | { xml_content: string | null }) => {
      const t = transferFor({ ...row, ...o })
      expect(t.qr).toBeNull()
      return t.noQr
    }
    expect(why({ seller_nip: '' })).toBe('no_code')
    expect(why({ xml_content: xml({ pay: '' }) })).toBe('no_account')
    expect(why({ currency: 'EUR' })).toBe('currency')
    expect(
      why({ xml_content: xml({ pay: '<RachunekBankowy><NrRB>DE89370400440532013000</NrRB></RachunekBankowy>' }) }),
    ).toBe('foreign_account')
    expect(
      why({
        xml_content: xml({
          pay: `<RachunekBankowy><NrRB>${ACC}</NrRB></RachunekBankowy><RachunekBankowyFaktora><NrRB>UA213223130000026007233566001</NrRB></RachunekBankowyFaktora>`,
        }),
      }),
    ).toBe('factor')
    expect(why({ xml_content: null })).toBe('loading')
  })
})

describe('Do zapłacenia: co jest na liście', () => {
  it('bez zapłaconych, zleconych w paczce, odrzuconych, „to nie moja faktura” i prywatnych', () => {
    expect(isToPay({ payment_status: 'unpaid', review_status: 'new' })).toBe(true)
    expect(isToPay({ payment_status: 'partial', review_status: 'accepted' })).toBe(true)
    for (const bad of [
      { payment_status: 'paid' },
      { payment_status: 'transfer_ordered' },
      { review_status: 'rejected' },
      { review_status: 'hidden' },
      { approval_status: 'rejected' },
      { not_mine_at: '2026-12-01' },
      { private_status: 'owed' },
    ])
      expect(isToPay(bad), JSON.stringify(bad)).toBe(false)
  })
  it('najbliższy termin na górze, bez terminu na końcu', () => {
    const r = (due_date: string | null, issue_date = '2026-12-01') => ({ due_date, issue_date })
    expect([r(null), r('2027-01-05'), r('2026-12-20')].sort(byDueDate).map(x => x.due_date)).toEqual([
      '2026-12-20',
      '2027-01-05',
      null,
    ])
  })
})

describe('Do zapłacenia: dane do skopiowania', () => {
  it('pola w kolejności formularza ukraińskiego banku', () => {
    expect(copyFields(row, transferFor(row)).map(f => [f.key, f.value])).toEqual([
      ['name', 'Hurtownia'],
      ['code', '14360570'],
      ['account', ACC],
      ['amount', '123,00'],
      ['title', 'Рахунок FV/1'],
    ])
  })
})
