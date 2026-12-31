import { describe, expect, it } from 'vitest'
import {
  PurchaseAi,
  bookingFor,
  buildPurchaseXml,
  isPhotoKsefNumber,
  makeLine,
  photoKsefNumber,
  rateCode,
  readingFromEdit,
  toPurchaseReading,
  totalsOf,
} from '@/lib/documents/photo-purchase-core'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { spotPaymentFromXml } from '@/lib/invoicing/paid-on-spot-core'
import { linesFromFa } from '@/lib/invoicing/line-allocations-core'
import { lineUnitNet } from '@/lib/invoicing/purchase-materials'

const ai = (o: Record<string, unknown>) => PurchaseAi.parse(o)

describe('odczyt zdjęcia faktury zakupowej', () => {
  it('stawki VAT z paragonu (litery) i z liczb', () => {
    expect(rateCode('A')).toBe('20')
    expect(rateCode('14')).toBe('14')
    expect(rateCode('7%')).toBe('7')
    expect(rateCode('zw')).toBe('zw')
    expect(rateCode(null)).toBe('20')
  })

  it('pozycja z ceny brutto: netto, VAT, cena jednostkowa', () => {
    const l = makeLine({ name: 'Mycie auta', quantity: 1, rate: '20', value: 65, prices: 'gross' })!
    expect(l.gross).toBe(65)
    expect(l.net).toBe(54.17)
    expect(l.vat).toBe(10.83)
  })

  it('myjnia JP DEWELOPER: karta, paragon z NIP firmy = faktura uproszczona, kategoria i projekt tylko z listy', () => {
    const r = toPurchaseReading(
      ai({
        doc_kind: 'receipt',
        number: '147595',
        issue_date: '2026-11-27',
        seller_name: 'JP DEWELOPER SP. Z O.O.',
        seller_nip: '584-283-58-25',
        buyer_nip: '1234567890',
        payment_method: 'card',
        paid: true,
        prices: 'gross',
        items: [{ name: 'Mycie SPA', quantity: 1, unit_price: 65, vat_rate: 'A', value: 65 }],
        gross_total: 65,
        summary: 'Mycie samochodu firmowego',
        category: 'samochody',
        project: 'Nieznany projekt',
        confidence: 0.9,
      }),
      { ourNip: '1234567890', categories: ['Samochody', 'Materiały'], projects: ['Budowa Kowalski'] },
    )
    expect(r.kind).toBe('simplified')
    expect(r.sellerNip).toBe('5842835825')
    expect(r.gross).toBe(65)
    expect(r.category).toBe('Samochody')
    expect(r.project).toBeNull()
    expect(r.paid).toBe(true)
    expect(bookingFor(r.kind).vat_deduction).toBeNull()
  })

  it('pozycje nie sumują się do kwoty z dokumentu → jedna pozycja na całą kwotę', () => {
    const r = toPurchaseReading(
      ai({
        prices: 'gross',
        items: [{ name: 'Klej', quantity: 2, value: 30, vat_rate: 20 }],
        gross_total: 100,
        vat_total: 16.67,
        summary: 'Materiały budowlane',
      }),
    )
    expect(r.lines).toHaveLength(1)
    expect(r.lines[0].gross).toBe(100)
    expect(r.lines[0].name).toBe('Materiały budowlane')
    expect(r.gross).toBe(100)
  })

  it('paragon bez NIP firmy: koszt bez odliczenia VAT', () => {
    expect(bookingFor('receipt')).toEqual({ kpir_category: 'no_vat_deduction', vat_deduction: '0' })
  })

  it('sumy liczone per stawka', () => {
    const lines = [
      makeLine({ name: 'a', rate: '20', value: 10, prices: 'net' })!,
      makeLine({ name: 'b', rate: '20', value: 10.01, prices: 'net' })!,
      makeLine({ name: 'c', rate: '7', value: 5, prices: 'net' })!,
    ]
    expect(totalsOf(lines)).toEqual({ net: 25.01, vat: 4.35, gross: 29.36 })
  })
})

describe('XML ze zdjęcia czyta reszta aplikacji', () => {
  const reading = toPurchaseReading(
    ai({
      doc_kind: 'invoice',
      number: 'FV 12/11/2026',
      issue_date: '2026-11-20',
      seller_name: 'Hurtownia <Budmat> & S-ka',
      seller_nip: '5260000000',
      payment_method: 'card',
      paid: true,
      paid_date: '2026-11-20',
      prices: 'net',
      items: [
        { name: 'Płyta GK 12,5 mm', unit: 'szt.', quantity: 10, unit_price: 25, vat_rate: 20, value: 250 },
        { name: 'Profil CW50', unit: 'mb', quantity: 30, unit_price: 5, vat_rate: 20, value: 150 },
      ],
      gross_total: 480,
      summary: 'Materiały na zabudowę g-k',
    }),
  )
  const xml = buildPurchaseXml(reading, { name: 'Fachowcy sp. z o.o.', nip: '1111111111' })
  const fa = parseFaXml(xml)

  it('podgląd: sprzedawca, numer, pozycje, suma', () => {
    expect(fa.seller.name).toBe('Hurtownia <Budmat> & S-ka')
    expect(fa.number).toBe('FV 12/11/2026')
    expect(fa.lines).toHaveLength(2)
    expect(fa.totalGross).toBe(480)
    expect(fa.vatRows[0]).toEqual({ rate: '20%', net: 400, vat: 80 })
    expect(fa.notes).toContain('Opis: Materiały na zabudowę g-k')
  })

  it('zapłata kartą widoczna dla automatu gotówka / karta', () => {
    expect(spotPaymentFromXml(xml, '2026-11-20')).toEqual({ method: 'card', date: '2026-11-20' })
  })

  it('przelew bez zapłaty: brak oznaczenia zapłaty, termin w XML', () => {
    const x = buildPurchaseXml(
      { ...reading, paid: false, paymentMethod: 'transfer', dueDate: '2026-12-04' },
      { name: 'F', nip: null },
    )
    expect(spotPaymentFromXml(x, null)).toBeNull()
    expect(parseFaXml(x).payment?.dueDates).toEqual(['2026-12-04'])
  })

  it('podział na pozycje i ceny materiałów', () => {
    const lines = linesFromFa(fa.lines, { net_amount: 400, gross_amount: 480 })
    expect(lines.map(l => l.net_amount)).toEqual([250, 150])
    expect(lineUnitNet(fa.lines[0])).toBe(25)
  })

  it('poprawka pozycji przelicza kwoty', () => {
    const r = readingFromEdit(reading, [
      { name: 'Płyta GK', unit: 'szt.', quantity: 10, rate: '20', value: 300, prices: 'gross' },
    ])
    expect(r.gross).toBe(300)
    expect(r.net).toBe(250)
  })

  it('numer zastępczy zamiast numeru KSeF', () => {
    expect(isPhotoKsefNumber(photoKsefNumber('abc'))).toBe(true)
    expect(isPhotoKsefNumber('1234567890-20261120-ABC')).toBe(false)
  })
})
