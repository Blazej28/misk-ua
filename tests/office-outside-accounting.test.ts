import { describe, expect, it } from 'vitest'
import { accountingServiceMatch, invoiceItemNames, outsideAccountingMatch } from '@/lib/office-commission/outside'

const FROM = '2026-12-17'
const xml = (...items: string[]) =>
  `<Faktura><Fa>${items.map(i => `<FaWiersz><P_7>${i}</P_7></FaWiersz>`).join('')}</Fa></Faktura>`

describe('usługi księgowe fakturowane poza MiSK', () => {
  it('rozpoznaje usługi księgowe w pozycjach faktury', () => {
    expect(accountingServiceMatch(['Usługi księgowe za 11/2026'])).toBeTruthy()
    expect(accountingServiceMatch(['Prowadzenie KPiR – grudzień'])).toBeTruthy()
    expect(accountingServiceMatch(['Obsługa kadrowo-płacowa 3 pracowników'])).toBeTruthy()
    expect(accountingServiceMatch(['Sporządzenie zeznania PIT-36'])).toBeTruthy()
    expect(accountingServiceMatch(['USLUGI KSIEGOWE'])).toBeTruthy()
    expect(accountingServiceMatch(['Paliwo ON', 'Księgarnia – książki'])).toBeNull()
  })

  it('czyta nazwy pozycji z XML KSeF', () => {
    expect(invoiceItemNames(xml('Usługi &amp; doradztwo', 'Paliwo'))).toEqual(['Usługi & doradztwo', 'Paliwo'])
  })

  it('tylko zakupy spoza programu, od 17.12.2026', () => {
    const base = {
      subject_type: 'Subject2',
      issue_date: '2026-12-18',
      seller_name: 'Kowalski',
      xml_content: xml('Usługi księgowe'),
    }
    expect(outsideAccountingMatch(base, FROM)).toBeTruthy()
    expect(outsideAccountingMatch({ ...base, misk_sales_invoice_id: 'x' }, FROM)).toBeNull()
    expect(outsideAccountingMatch({ ...base, issue_date: '2026-12-16' }, FROM)).toBeNull()
    expect(outsideAccountingMatch({ ...base, subject_type: 'Subject1' }, FROM)).toBeNull()
    expect(
      outsideAccountingMatch({ ...base, seller_name: 'Biuro Rachunkowe Anna', xml_content: xml('Abonament') }, FROM),
    ).toContain('sprzedawca')
    expect(outsideAccountingMatch({ ...base, xml_content: xml('Materiały biurowe') }, FROM)).toBeNull()
  })
})
