import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { spreadsheetText, xlsxText } from '@/lib/documents/spreadsheet-text'

describe('tekst z arkusza do odczytu AI', () => {
  it('czyta xlsx: wspólne teksty, liczby, puste komórki', () => {
    const zip = zipSync({
      'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Przychody" sheetId="1"/></sheets></workbook>'),
      'xl/sharedStrings.xml': strToU8(
        '<sst><si><t>Data</t></si><si><t>Kwota &amp; VAT</t></si><si><r><t>Razem</t></r></si></sst>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>46000</v></c><c r="C2"><v>1230.5</v></c></row><row r="3"><c r="A3" t="s"><v>2</v></c><c r="C3" t="inlineStr"><is><t>1230,50</t></is></c></row></sheetData></worksheet>',
      ),
    })
    expect(xlsxText(zip)).toBe('### Arkusz: Przychody\nData\t\tKwota & VAT\n46000\t\t1230.5\nRazem\t\t1230,50')
  })
  it('CSV jako tekst, inne formaty i uszkodzony plik → null', () => {
    expect(spreadsheetText(strToU8('a;b\n1;2'), 'text/csv')).toBe('a;b\n1;2')
    expect(spreadsheetText(strToU8('x'), 'application/vnd.ms-excel')).toBeNull()
    expect(xlsxText(strToU8('nie zip'))).toBeNull()
  })
})
