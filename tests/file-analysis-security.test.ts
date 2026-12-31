import { describe, expect, test } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { sniffAnalysisFile, tableFromRows } from '@/lib/file-analysis/read'
import { detectKind, suggestFor } from '@/lib/file-analysis/suggest'
import { inspectXlsx, readXlsxSheets } from '@/lib/import/xlsx'
import { decodeText } from '@/lib/import/text'

// Wyłącznie dane fikcyjne.

const WB = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dane" sheetId="1" r:id="rId1"/></sheets></workbook>`
const RELS = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>`
const sheet = (body: string) =>
  `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`
const ROWS = `<row r="1"><c r="A1" t="inlineStr"><is><t>Nr</t></is></c><c r="B1" t="inlineStr"><is><t>Kwota</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>FV/1</t></is></c><c r="B2"><f>WEBSERVICE("http://x")</f><v>100</v></c></row>`

function book(extra: Record<string, Uint8Array> = {}, sheetXml = sheet(ROWS)) {
  return zipSync({
    'xl/workbook.xml': strToU8(WB),
    'xl/_rels/workbook.xml.rels': strToU8(RELS),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
    ...extra,
  })
}

describe('Analiza plików – bezpieczeństwo odczytu', () => {
  test('makra i osadzone obiekty są wykrywane i nie są rozpakowywane; formuła nie jest liczona', () => {
    const bytes = book({
      'xl/vbaProject.bin': new Uint8Array([1, 2, 3]),
      'xl/embeddings/oleObject1.bin': strToU8('MZ...'),
      'xl/externalLinks/externalLink1.xml': strToU8('<externalLink/>'),
      'xl/printerSettings/printerSettings1.bin': new Uint8Array([0]),
    })
    expect(inspectXlsx(bytes)).toEqual({ macros: true, embedded: true, external: true })
    const [s] = readXlsxSheets(bytes)
    // tylko zapisana wartość (100), formuła WEBSERVICE nigdy nie jest wykonywana
    expect(s.rows).toEqual([
      ['Nr', 'Kwota'],
      ['FV/1', 100],
    ])
  })

  test('zwykły plik bez makr – brak ostrzeżeń (ustawienia drukarki to nie makro)', () => {
    expect(inspectXlsx(book({ 'xl/printerSettings/printerSettings1.bin': new Uint8Array([0]) }))).toEqual({
      macros: false,
      embedded: false,
      external: false,
    })
  })

  test('XML z DOCTYPE/ENTITY (billion laughs, XXE) jest odrzucany', () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE lol [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;">]>${sheet('<row r="1"><c r="A1" t="inlineStr"><is><t>&b;</t></is></c></row>').replace('<?xml version="1.0"?>', '')}`
    expect(() => readXlsxSheets(book({}, evil))).toThrow(/podejrzaną/)
  })

  test('bomba zip (deklarowany ogromny rozmiar po rozpakowaniu) jest odrzucana przed rozpakowaniem', () => {
    // 400 MB zer kompresuje się do ~400 KB – zamiast tego podmieniamy deklarowany rozmiar w nagłówkach zip
    const bytes = book()
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    // wpisy centralnego katalogu (PK\x01\x02): rozmiar po rozpakowaniu na offsecie 24
    for (let i = 0; i < bytes.length - 4; i++)
      if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 900 * 1024 * 1024, true)
    expect(() => readXlsxSheets(bytes)).toThrow(/za duży|Nie udało się/)
  })

  test('rozpoznanie pliku po zawartości, nie po nazwie', () => {
    const pk = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0])
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0])
    const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1])
    const csv = strToU8('Nr;Kwota\nFV/1;100\n')
    expect(sniffAnalysisFile('a.xlsx', pk)).toBe('ok')
    expect(sniffAnalysisFile('a.xlsm', pk)).toBe('ok')
    expect(sniffAnalysisFile('wirus.xlsx', exe)).toBe('not_excel')
    expect(sniffAnalysisFile('stary.xlsx', xls)).toBe('old_format')
    expect(sniffAnalysisFile('a.csv', csv)).toBe('ok')
    expect(sniffAnalysisFile('wirus.csv', exe)).toBe('not_text')
    expect(sniffAnalysisFile('a.csv', pk)).toBe('not_text')
    expect(sniffAnalysisFile('dane.txt', new Uint8Array([0x41, 0, 0x42]))).toBe('not_text')
    expect(sniffAnalysisFile('program.exe', exe)).toBe('bad_type')
    expect(sniffAnalysisFile('skrypt.js', csv)).toBe('bad_type')
    expect(sniffAnalysisFile('a.xls', xls)).toBe('old_format')
  })

  test('„Tekst Unicode” z Excela (UTF-16 z BOM) jest czytany', () => {
    const s = 'Nr\tKwota\nFV/ł\t1'
    const bytes = new Uint8Array(2 + s.length * 2)
    bytes[0] = 0xff
    bytes[1] = 0xfe
    for (let i = 0; i < s.length; i++) new DataView(bytes.buffer).setUint16(2 + i * 2, s.charCodeAt(i), true)
    expect(sniffAnalysisFile('a.txt', bytes.subarray(0, 64))).toBe('ok')
    expect(decodeText(bytes)).toBe(s)
  })
})

describe('Analiza plików – MiSKa proponuje', () => {
  const invoices = tableFromRows('T1', 'faktury.xlsx', [
    ['Numer faktury', 'Data wystawienia', 'Kontrahent', 'NIP', 'Netto', 'VAT', 'Brutto'],
    ['FV/1/2026', '2026-01-05', 'Alfa sp. z o.o.', '1111111111', 100, 23, 123],
    ['FV/2/2026', '2026-01-20', 'Beta', '2222222222', 20000, 4600, 24600],
    ['FV/2/2026', '2026-02-03', 'Beta', '2222222222', 50, 11.5, 62],
    ['FV/3/2026', '2026-02-10', 'Alfa sp. z o.o.', '1111111111', 10, 2.3, 12.3],
  ])!
  const bank = tableFromRows('T2', 'wyciag.csv', [
    ['Data operacji', 'Nadawca / odbiorca', 'Tytuł', 'Kwota', 'Saldo po operacji'],
    ['2026-01-10', 'Alfa sp. z o.o.', 'FV/1/2026', 123, 1123],
    ['2026-01-25', 'Beta', 'przelew', -24600, 500],
    ['2026-02-04', 'Gamma', 'czynsz', -1500, -1000],
  ])!

  test('rozpoznaje rodzaj pliku', () => {
    expect(detectKind(invoices)).toBe('invoices')
    expect(detectKind(bank)).toBe('bank')
    const ledger = tableFromRows('T3', 'zapisy.xlsx', [
      ['Konto', 'Data', 'Opis', 'Wn', 'Ma'],
      ['201-1', '2026-01-01', 'FV', 100, null],
      ['201-1', '2026-01-02', 'zapłata', null, 100],
    ])!
    expect(detectKind(ledger)).toBe('ledger')
  })

  test('najpierw to, co zauważyła w danych: duplikaty, brutto ≠ netto + VAT, kwoty od 15 000 грн', () => {
    const s = suggestFor([invoices])
    expect(s[0].finding).toMatch(/1 numer występuje kilka razy/)
    expect(s.some(x => x.finding?.includes('brutto ≠ netto + VAT'))).toBe(true)
    expect(s.some(x => x.finding?.includes('od 15 000 грн'))).toBe(true)
    // polecenia z prawdziwymi nazwami kolumn z pliku
    expect(s.some(x => x.prompt.includes('„Numer faktury”'))).toBe(true)
    expect(s.length).toBeLessThanOrEqual(6)
  })

  test('dwa pliki: wyciąg i faktury – porównanie płatności', () => {
    const s = suggestFor([invoices, bank])
    expect(s.some(x => x.label === 'Które faktury są zapłacone')).toBe(true)
  })

  test('zwykła tabela bez rozpoznanych kolumn – brak dziwnych podpowiedzi', () => {
    const t = tableFromRows('T1', 'x.csv', [
      ['Kolor', 'Rozmiar'],
      ['czerwony', 'M'],
      ['zielony', 'L'],
    ])!
    expect(suggestFor([t])).toEqual([])
  })
})
