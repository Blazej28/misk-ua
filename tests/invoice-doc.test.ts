import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { invoiceDocFormat, readInvoiceDoc } from '@/lib/invoice-doc'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { documentLines } from '@/lib/ksef/related-invoice'
import { extractDueDate } from '@/lib/invoicing/purchase-due-core'
import { faSummary } from '@/lib/jpk/fa-summary'
import { ksefXmlToCopy } from '@/lib/invoicing/ksef-copy'

// Przegląd architektury A3-05: jeden model treści faktury (lib/invoice-doc) zamiast osobnych czytników XML.

const FOREIGN = `<?xml version="1.0"?><tns:Faktura xmlns:tns="http://crd.gov.pl/wzor/2025/06/25/13775/">
<tns:Naglowek><tns:KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</tns:KodFormularza></tns:Naglowek>
<tns:Podmiot1><tns:DaneIdentyfikacyjne><tns:KodUE>DE</tns:KodUE><tns:NrVatUE>123456789</tns:NrVatUE><tns:Nazwa>Bau GmbH &amp; Co</tns:Nazwa></tns:DaneIdentyfikacyjne><tns:Adres><tns:KodKraju>DE</tns:KodKraju></tns:Adres></tns:Podmiot1>
<tns:Podmiot2><tns:DaneIdentyfikacyjne><tns:NIP>1234563218</tns:NIP><tns:Nazwa>Zefir</tns:Nazwa></tns:DaneIdentyfikacyjne></tns:Podmiot2>
<tns:Fa><tns:KodWaluty>EUR</tns:KodWaluty><tns:P_1>2026-05-01</tns:P_1><tns:P_2>INV/1</tns:P_2><tns:KursWalutyZ>4,25</tns:KursWalutyZ>
<tns:P_13_1>100.00</tns:P_13_1><tns:P_14_1>23.00</tns:P_14_1><tns:P_14_1W>97.75</tns:P_14_1W><tns:P_13_6_2>10</tns:P_13_6_2><tns:P_15>133</tns:P_15>
<tns:Adnotacje><tns:P_16>2</tns:P_16><tns:P_18>1</tns:P_18><tns:P_18A>1</tns:P_18A><tns:Zwolnienie><tns:P_19>1</tns:P_19><tns:P_19B>art. 135</tns:P_19B></tns:Zwolnienie></tns:Adnotacje>
<tns:RodzajFaktury>VAT</tns:RodzajFaktury>
<tns:FaWiersz><tns:NrWierszaFa>1</tns:NrWierszaFa><tns:P_7>Płyty &lt;GK&gt;</tns:P_7><tns:P_11>100</tns:P_11><tns:P_11A>123</tns:P_11A><tns:P_12>23</tns:P_12><tns:GTU>GTU_12</tns:GTU></tns:FaWiersz>
<tns:Platnosc><tns:TerminPlatnosci><tns:Termin>2026-06-10</tns:Termin></tns:TerminPlatnosci><tns:TerminPlatnosci><tns:Termin>2026-05-20</tns:Termin></tns:TerminPlatnosci></tns:Platnosc>
</tns:Fa></tns:Faktura>`

describe('readInvoiceDoc (FA z KSeF)', () => {
  it('czyta sumy wg grup, VAT w PLN, kurs, identyfikatory i adnotacje', () => {
    const doc = readInvoiceDoc(FOREIGN)!
    expect(doc.format).toBe('fa3')
    expect(doc.currency).toBe('EUR')
    expect(doc.sums).toEqual({
      '1': { net: 100, vat: 23, vatHome: 97.75 },
      '6_2': { net: 10, vat: 0, vatHome: null },
    })
    expect(doc.fxRate).toBe(4.25)
    expect(doc.sellerIds).toEqual({ euCode: 'DE', euVat: '123456789' })
    expect(doc.seller.name).toBe('Bau GmbH & Co')
    expect(doc.annotations).toMatchObject({
      reverseCharge: true,
      splitPayment: true,
      cashMethod: false,
      exemption: { type: 'dyrektywa', basis: 'art. 135' },
    })
    expect(doc.lines[0]).toMatchObject({ name: 'Płyty <GK>', gross: '123', gtu: 'GTU_12' })
  })

  it('nie e-faktura albo zepsuty plik = null; parseFaXml zostaje zgodny', () => {
    expect(readInvoiceDoc('<Inny/>')).toBeNull()
    expect(readInvoiceDoc('')).toBeNull()
    expect(readInvoiceDoc(null)).toBeNull()
    expect(invoiceDocFormat(FOREIGN)).toBe('fa3')
    expect(invoiceDocFormat('<Inny/>')).toBeNull()
    expect(parseFaXml(FOREIGN).number).toBe('INV/1')
  })

  it('konsumenci czytają z modelu: pozycje także z prefiksem przestrzeni nazw, terminy, JPK, kopia', () => {
    expect(documentLines(FOREIGN)).toEqual([{ text: 'Płyty <GK>', amount: 123 }])
    expect(extractDueDate(FOREIGN)).toBe('2026-05-20')
    const s = faSummary(FOREIGN)!
    expect(s.groups['1']).toEqual({ net: 425, vat: 97.75 })
    expect(s.reverseCharge).toBe(true)
    expect(s.sellerVatId).toBe('DE123456789')
    expect(s.gtu).toEqual(['GTU_12'])
    const copy = ksefXmlToCopy(FOREIGN)
    expect(copy).toMatchObject({ split_payment: true, exemption_type: 'dyrektywa', exemption_basis: 'art. 135' })
  })
})

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(n) ? [p] : []
  })
}

describe('jeden czytnik e-faktury', () => {
  it('fast-xml-parser tylko w adapterze faktur i w importach innych formatów (lista może tylko maleć)', () => {
    const allowed = new Set([
      join('lib', 'invoice-doc', 'fa3.ts'),
      join('lib', 'bank', 'parse.ts'),
      join('lib', 'couriers', 'carriers', 'dpd.ts'),
      join('lib', 'import', 'jpk.ts'),
      join('lib', 'import', 'xlsx.ts'),
      // odczyt plików KEDU (ZUS) do podglądu – nie faktury
      join('lib', 'zus', 'kedu-read.ts'),
      // odpowiedź SOAP rejestru beneficjentów (CRBR) – nie faktury
      join('lib', 'registry', 'crbr.ts'),
    ])
    const users = ['app', 'lib', 'components']
      .flatMap(files)
      .filter(f => readFileSync(f, 'utf8').includes("from 'fast-xml-parser'"))
    expect(users.filter(f => !allowed.has(f))).toEqual([])
  })

  it('kod nie wycina pozycji faktury z XML wyrażeniami regularnymi', () => {
    const bad = ['app', 'lib', 'components']
      .flatMap(files)
      .filter(f => /matchAll?\(\/<\(\?:\\w\+:\)\?FaWiersz|<FaWiersz>\(\[/.test(readFileSync(f, 'utf8')))
    expect(bad).toEqual([])
  })
})
