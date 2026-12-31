import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { ksefXmlToCopy, ksefRateToCode, KsefCopyError } from '@/lib/invoicing/ksef-copy'

const xml = (
  fa: string,
  buyer = '<DaneIdentyfikacyjne><NIP>5260250274</NIP><Nazwa>Fachowcy sp. z o.o.</Nazwa></DaneIdentyfikacyjne><Adres><KodKraju>PL</KodKraju><AdresL1>ul. Długa 1</AdresL1><AdresL2>00-950 Warszawa</AdresL2></Adres>',
) => `<?xml version="1.0"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Podmiot1><DaneIdentyfikacyjne><NIP>1234563218</NIP><Nazwa>Sprzedawca</Nazwa></DaneIdentyfikacyjne></Podmiot1>
  <Podmiot2>${buyer}</Podmiot2>
  <Fa>${fa}</Fa>
  <Stopka><Informacje><StopkaFaktury>Dziękujemy</StopkaFaktury></Informacje></Stopka>
</Faktura>`

const base = `<KodWaluty>PLN</KodWaluty><P_1>2026-10-05</P_1><P_1M>Kraków</P_1M><P_2>OBE/05/10/2026</P_2><P_6>2026-10-05</P_6>
  <Adnotacje><P_16>2</P_16><P_17>2</P_17><P_18>2</P_18><P_18A>1</P_18A><Zwolnienie><P_19N>1</P_19N></Zwolnienie></Adnotacje>
  <RodzajFaktury>VAT</RodzajFaktury>
  <FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Tynki maszynowe</P_7><P_8A>m2</P_8A><P_8B>120.5</P_8B><P_9A>45.00</P_9A><P_11>5422.50</P_11><P_12>8</P_12></FaWiersz>
  <FaWiersz><NrWierszaFa>2</NrWierszaFa><P_7>Materiał</P_7><P_8A>szt.</P_8A><P_8B>3</P_8B><P_9A>100</P_9A><P_10>30</P_10><P_11>270</P_11><P_12>23</P_12></FaWiersz>
  <Platnosc><TerminPlatnosci><Termin>2026-10-19</Termin></TerminPlatnosci><FormaPlatnosci>6</FormaPlatnosci></Platnosc>`

describe('Wystaw ponownie z faktury pobranej z KSeF', () => {
  it('kopiuje nabywcę, pozycje, stawki, płatność i uwagi', () => {
    const c = ksefXmlToCopy(xml(base))
    expect(c.kind).toBe('VAT')
    expect(c.buyer_id_type).toBe('NIP')
    expect(c.buyer_nip).toBe('5260250274')
    expect(c.buyer_name).toBe('Fachowcy sp. z o.o.')
    expect(c).toMatchObject({ buyer_address: 'ul. Długa 1', buyer_postal_code: '00-950', buyer_city: 'Warszawa' })
    expect(c.payment_method).toBe('transfer')
    expect(c.due_date).toBe('2026-10-19')
    expect(c.issue_date).toBe('2026-10-05')
    expect(c.split_payment).toBe(true)
    expect(c.notes).toBe('Dziękujemy')
    expect(c.calc_from).toBe('net')
    expect(c.items).toHaveLength(2)
    expect(c.items[0]).toMatchObject({
      name: 'Tynki maszynowe',
      unit: 'm2',
      quantity: '120.5',
      unit_price: '45',
      vat_rate: '8',
    })
    // Rabat kwotowy: cena z wartości pozycji
    expect(c.items[1]).toMatchObject({ quantity: '3', unit_price: '90', vat_rate: '23' })
  })

  it('nie kopiuje korekty', () => {
    expect(() => ksefXmlToCopy(xml(base.replace('<RodzajFaktury>VAT', '<RodzajFaktury>KOR')))).toThrow(KsefCopyError)
  })

  it('nabywca z UE i ceny brutto', () => {
    const fa = `<KodWaluty>EUR</KodWaluty><P_1>2026-10-05</P_1><RodzajFaktury>UPR</RodzajFaktury>
      <FaWiersz><P_7>Usługa</P_7><P_8B>1</P_8B><P_9B>123</P_9B><P_11A>123</P_11A><P_12>np II</P_12></FaWiersz>`
    const c = ksefXmlToCopy(
      xml(
        fa,
        '<DaneIdentyfikacyjne><KodUE>DE</KodUE><NrVatUE>123456789</NrVatUE><Nazwa>GmbH</Nazwa></DaneIdentyfikacyjne>',
      ),
      { dueDate: '2026-11-01' },
    )
    expect(c).toMatchObject({
      kind: 'UPR',
      currency: 'EUR',
      calc_from: 'gross',
      buyer_id_type: 'UE',
      buyer_eu_code: 'DE',
      buyer_tax_id: '123456789',
      due_date: '2026-11-01',
      payment_method: 'transfer',
    })
    expect(c.items[0]).toMatchObject({ unit_price: '123', vat_rate: 'np II', unit: 'szt.' })
  })

  it.skipIf(IS_UA)('stawki z FA(2)', () => {
    expect(ksefRateToCode('0', false)).toBe('0 KR')
    expect(ksefRateToCode('np', false)).toBe('np I')
    expect(ksefRateToCode(undefined, true)).toBe('marza')
  })
})
