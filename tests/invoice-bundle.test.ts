import { describe, expect, it } from 'vitest'
import { invoiceNumberIn, ksefNumberIn, partsFromAi, splitInvoicePages } from '@/lib/documents/bundle-core'

const page = (head: string, extra: string[] = []) => [
  'Miejsce wystawienia  Gdańsk',
  'Data wystawienia  31-07-2026',
  'Sprzedawca  Nabywca',
  'FIRMA SP. Z O.O.  KLIENT SP. Z O.O.',
  'NIP: 1234563218  NIP: 5892065045',
  head,
  'Lp.  Nazwa towaru lub usługi  Jm.  Ilość  Cena netto  Wartość netto  Stawka VAT  Kwota VAT  Wartość brutto',
  '1  Wykonanie prac ogólnobudowlanych  szt.  1  1 000,00  1 000,00  8%  80,00  1 080,00',
  ...extra,
]
const continuation = [
  'Zieliński Błażej',
  'Podpis osoby upoważnionej do wystawienia  Podpis osoby upoważnionej do odbioru',
  'Fakturowo.pl',
]

describe('plik zbiorczy faktur', () => {
  it('czyta numer faktury z nagłówka', () => {
    expect(invoiceNumberIn(['Faktura MPP FMPP/57/04/2025'])).toBe('FMPP/57/04/2025')
    expect(invoiceNumberIn(['Sprzedawca  Faktura VAT 02/02/2026'])).toBe('02/02/2026')
    expect(invoiceNumberIn(['Faktura VAT nr FV/12/2026 z dnia 12-03-2026'])).toBe('FV/12/2026')
    expect(invoiceNumberIn(['Faktura z dnia 12-03-2026'])).toBeNull()
    expect(invoiceNumberIn(['Zeskanuj kod QR i zweryfikuj fakturę w KSeF!'])).toBeNull()
  })

  it('czyta numer KSeF', () => {
    expect(ksefNumberIn('Numer KSeF: 1234563218-20260731-97B757000001-FA')).toBe('1234563218-20260731-97B757000001-FA')
  })

  it('dzieli strony na faktury, druga strona tej samej faktury zostaje razem', () => {
    const parts = splitInvoicePages([
      page('Faktura MPP FMPP/57/04/2025'),
      page('Faktura MPP FMPP/56/04/2025'),
      page('Faktura VAT 02/02/2026'),
      continuation.concat([
        'jeszcze jedna linia tekstu, żeby strona miała warstwę tekstową i ponad osiemdziesiąt znaków',
      ]),
      page('Faktura MPP FMPP/55/04/2025', ['Numer KSeF: 1234563218-20260731-97B757000001-FA']),
    ])
    expect(parts).toEqual([
      { from: 1, to: 1, number: 'FMPP/57/04/2025', ksef: null },
      { from: 2, to: 2, number: 'FMPP/56/04/2025', ksef: null },
      { from: 3, to: 4, number: '02/02/2026', ksef: null },
      { from: 5, to: 5, number: 'FMPP/55/04/2025', ksef: '1234563218-20260731-97B757000001-FA' },
    ])
  })

  it('jedna faktura na kilku stronach z powtórzonym nagłówkiem to nie plik zbiorczy', () => {
    expect(
      splitInvoicePages([page('Faktura VAT FV/1/2026'), page('Faktura VAT FV/1/2026'), page('Faktura VAT FV/1/2026')]),
    ).toBeNull()
  })

  it('skan bez tekstu nie jest dzielony po tekście', () => {
    expect(splitInvoicePages([[], [], []])).toBeNull()
  })

  it('podział z AI musi pokrywać wszystkie strony po kolei', () => {
    expect(
      partsFromAi(
        [
          { from: 1, to: 2, number: 'A/1' },
          { from: 3, to: 3 },
        ],
        3,
      ),
    ).toEqual([
      { from: 1, to: 2, number: 'A/1', ksef: null },
      { from: 3, to: 3, number: null, ksef: null },
    ])
    expect(
      partsFromAi(
        [
          { from: 1, to: 2 },
          { from: 4, to: 4 },
        ],
        4,
      ),
    ).toBeNull()
    expect(partsFromAi([{ from: 1, to: 3 }], 3)).toBeNull()
    expect(partsFromAi([], 3)).toBeNull()
  })
})
