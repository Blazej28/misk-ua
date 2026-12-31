import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'fs'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { faToPreview } from '@/lib/ksef/fa-preview'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'

const xml = `<?xml version="1.0"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Podmiot1><DaneIdentyfikacyjne><NIP>1234563218</NIP><Nazwa>Sprzedawca sp. z o.o.</Nazwa></DaneIdentyfikacyjne><Adres><KodKraju>PL</KodKraju><AdresL1>ul. Krótka 2</AdresL1><AdresL2>30-001 Kraków</AdresL2></Adres></Podmiot1>
  <Podmiot2><DaneIdentyfikacyjne><NIP>5260250274</NIP><Nazwa>OBE sp. z o.o.</Nazwa></DaneIdentyfikacyjne><Adres><KodKraju>PL</KodKraju><AdresL1>ul. Długa 1</AdresL1><AdresL2>00-950 Warszawa</AdresL2></Adres></Podmiot2>
  <Fa><KodWaluty>PLN</KodWaluty><P_1>2026-10-05</P_1><P_1M>Kraków</P_1M><P_2>OBE/05/10/2026</P_2><P_6>2026-10-05</P_6>
  <P_13_1>5692.50</P_13_1><P_14_1>1309.28</P_14_1><P_15>7001.78</P_15>
  <RodzajFaktury>VAT</RodzajFaktury>
  <FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Tynki maszynowe</P_7><P_8A>m2</P_8A><P_8B>120.5</P_8B><P_9A>45.00</P_9A><P_11>5422.50</P_11><P_12>23</P_12></FaWiersz>
  <FaWiersz><NrWierszaFa>2</NrWierszaFa><P_7>Materiał</P_7><P_8A>szt.</P_8A><P_8B>3</P_8B><P_9A>90</P_9A><P_11>270</P_11><P_12>23</P_12></FaWiersz>
  <Platnosc><TerminPlatnosci><Termin>2026-10-19</Termin></TerminPlatnosci><FormaPlatnosci>6</FormaPlatnosci><RachunekBankowy><NrRB>61109010140000071219812874</NrRB></RachunekBankowy></Platnosc></Fa>
</Faktura>`

const QR = 'https://qr-test.ksef.mf.gov.pl/invoice/1234563218/05-10-2026/abc'
const LOGO = 'data:image/png;base64,AAAA'

describe('faktura sprzedaży z KSeF w szablonie premium', () => {
  const p = faToPreview(parseFaXml(xml), {
    id: 'k1',
    company_id: 'c1',
    ksef_number: '1234563218-20261005-ABCDEF-01',
    payment_status: 'unpaid',
    paid_amount: 0,
    ksef_qr_url: QR,
    seller_logo: LOGO,
  })

  it('przenosi dane z XML: numer, strony, pozycje, sumy, płatność', () => {
    expect(p.invoice).toMatchObject({
      number: 'OBE/05/10/2026',
      status: 'issued',
      kind: 'VAT',
      issue_date: '2026-10-05',
      due_date: '2026-10-19',
      buyer_name: 'OBE sp. z o.o.',
      buyer_nip: '5260250274',
      buyer_city: 'Warszawa',
      payment_method: 'transfer',
      bank_account: '61109010140000071219812874',
    })
    expect(p.invoice.seller).toMatchObject({ name: 'Sprzedawca sp. z o.o.', nip: '1234563218', city: 'Kraków' })
    expect(p.items).toHaveLength(2)
    expect(p.items[0]).toMatchObject({
      name: 'Tynki maszynowe',
      quantity: 120.5,
      unit_price: 45,
      vat_rate: '23',
      net: 5422.5,
    })
    expect(Number(p.invoice.gross_total)).toBeCloseTo(7001.78)
  })

  it('pozycja bez kwoty brutto w XML: VAT liczony ze stawki, a nie ujemny', () => {
    expect(p.items[1]).toMatchObject({ net: 270, vat: 62.1, gross: 332.1 })
  })

  it('rysuje szablon premium z logo i kodem QR KSeF', () => {
    const html = renderToStaticMarkup(createElement(InvoicePreview, { invoice: p.invoice, items: p.items }))
    expect(html).toContain('data-print-template="premium-1"')
    expect(html).toContain('bg-[#0b1f3a]')
    expect(html).toContain(LOGO)
    expect(html).toContain('OBE/05/10/2026')
  })

  it('bez kodu weryfikacyjnego (np. faktura ze zdjęcia) nie udaje numeru KSeF', () => {
    const q = faToPreview(parseFaXml(xml), { id: 'k1', company_id: 'c1', ksef_number: 'PHOTO-1', ksef_qr_url: null })
    expect(q.invoice.ksef_number).toBeNull()
  })

  it.skipIf(IS_UA)('tylko faktury sprzedaży: zakupy zostają w widoku KSeF', () => {
    const page = readFileSync('app/(dashboard)/ksef/[id]/page.tsx', 'utf8')
    expect(page).toContain("meta.subject_type === 'Subject1'")
    expect(page).toContain('<InvoicePreview')
    expect(page).toContain('ksef_qr_url: null') // bez kodu QR KSeF poza PL
  })
})
