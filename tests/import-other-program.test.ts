import { IS_UA } from '@/lib/country'
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { zipSync, strToU8 } from 'fflate'
import { parseJpk, looksLikeJpk, splitAddress } from '@/lib/import/jpk'
import { analyzeTable, buildFromTable } from '@/lib/import/tabular'
import { decodeText, parseAmount, parseCsv, parseDate, normalizeNip, normalizeVatRate } from '@/lib/import/text'
import { readXlsx } from '@/lib/import/xlsx'
import { contractorSchema, invoiceSchema, productSchema, sanitizeList, contractorPatch } from '@/lib/import/sanitize'

const JPK_FA = `<?xml version="1.0" encoding="UTF-8"?>
<tns:JPK xmlns:tns="http://jpk.mf.gov.pl/wzor/2022/02/17/02171/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2018/08/24/eD/DefinicjeTypy/">
  <tns:Naglowek><tns:KodFormularza kodSystemowy="JPK_FA (4)" wersjaSchemy="1-0">JPK_FA</tns:KodFormularza></tns:Naglowek>
  <tns:Podmiot1><tns:NIP>5260250274</tns:NIP></tns:Podmiot1>
  <tns:Faktura>
    <tns:KodWaluty>PLN</tns:KodWaluty>
    <tns:P_1>2025-03-07</tns:P_1>
    <tns:P_2A>FV/12/03/2025</tns:P_2A>
    <tns:P_3A>Kowalski Budownictwo Sp. z o.o.</tns:P_3A>
    <tns:P_3B>ul. Polna 1, 00-950 Warszawa</tns:P_3B>
    <tns:P_5A>PL</tns:P_5A>
    <tns:P_5B>PL 526-025-02-74</tns:P_5B>
    <tns:P_6>2025-03-05</tns:P_6>
    <tns:P_13_1>1000.00</tns:P_13_1><tns:P_14_1>230.00</tns:P_14_1>
    <tns:P_13_2>100.00</tns:P_13_2><tns:P_14_2>8.00</tns:P_14_2>
    <tns:P_15>1338.00</tns:P_15>
    <tns:RodzajFaktury>VAT</tns:RodzajFaktury>
  </tns:Faktura>
  <tns:Faktura>
    <tns:KodWaluty>PLN</tns:KodWaluty>
    <tns:P_1>2025-04-02</tns:P_1>
    <tns:P_2A>FK/1/04/2025</tns:P_2A>
    <tns:P_3A>Kowalski Budownictwo Sp. z o.o.</tns:P_3A>
    <tns:P_5B>5260250274</tns:P_5B>
    <tns:P_13_1>-100.00</tns:P_13_1><tns:P_14_1>-23.00</tns:P_14_1>
    <tns:P_15>-123.00</tns:P_15>
    <tns:RodzajFaktury>KOREKTA</tns:RodzajFaktury>
    <tns:NrFaKorygowanej>FV/12/03/2025</tns:NrFaKorygowanej>
  </tns:Faktura>
  <tns:FakturaCtrl><tns:LiczbaFaktur>2</tns:LiczbaFaktur></tns:FakturaCtrl>
  <tns:FakturaWiersz>
    <tns:P_2B>FV/12/03/2025</tns:P_2B><tns:P_7>Montaż okien</tns:P_7><tns:P_8A>szt.</tns:P_8A><tns:P_8B>2</tns:P_8B>
    <tns:P_9A>500.00</tns:P_9A><tns:P_11>1000.00</tns:P_11><tns:P_12>23</tns:P_12>
  </tns:FakturaWiersz>
  <tns:FakturaWiersz>
    <tns:P_2B>FV/12/03/2025</tns:P_2B><tns:P_7>Transport</tns:P_7><tns:P_8B>1</tns:P_8B>
    <tns:P_9A>100.00</tns:P_9A><tns:P_11>100.00</tns:P_11><tns:P_12>8</tns:P_12>
  </tns:FakturaWiersz>
</tns:JPK>`

const JPK_V7 = `<?xml version="1.0" encoding="UTF-8"?>
<JPK xmlns="http://crd.gov.pl/wzor/2021/12/27/11148/">
  <Naglowek><KodFormularza kodSystemowy="JPK_V7M (2)" wersjaSchemy="1-0E">JPK_VAT</KodFormularza></Naglowek>
  <Ewidencja>
    <SprzedazWiersz><LpSprzedazy>1</LpSprzedazy><KodKrajuNadaniaTIN>PL</KodKrajuNadaniaTIN><NrKontrahenta>5260250274</NrKontrahenta>
      <NazwaKontrahenta>Kowalski</NazwaKontrahenta><DowodSprzedazy>1/2025</DowodSprzedazy><DataWystawienia>2025-01-10</DataWystawienia>
      <K_19>200.00</K_19><K_20>46.00</K_20><K_17>100</K_17><K_18>8</K_18></SprzedazWiersz>
    <SprzedazWiersz><LpSprzedazy>2</LpSprzedazy><NrKontrahenta>brak</NrKontrahenta><NazwaKontrahenta>brak</NazwaKontrahenta>
      <DowodSprzedazy>RK 01/2025</DowodSprzedazy><DataWystawienia>2025-01-31</DataWystawienia><TypDokumentu>RO</TypDokumentu><K_19>50</K_19><K_20>11.5</K_20></SprzedazWiersz>
    <SprzedazCtrl><LiczbaWierszySprzedazy>2</LiczbaWierszySprzedazy></SprzedazCtrl>
  </Ewidencja>
</JPK>`

describe('JPK_FA', () => {
  const r = parseJpk(JPK_FA)
  it('rozpoznaje plik JPK', () => {
    expect(looksLikeJpk(JPK_FA)).toBe(true)
    expect(r.format).toBe('jpk_fa')
  })
  it.skipIf(IS_UA)('czyta faktury z kwotami i pozycjami', () => {
    expect(r.invoices).toHaveLength(2)
    const fv = r.invoices[0]
    expect(fv).toMatchObject({
      number: 'FV/12/03/2025',
      issue_date: '2025-03-07',
      sale_date: '2025-03-05',
      counterparty_nip: '5260250274',
      net_amount: 1100,
      vat_amount: 238,
      gross_amount: 1338,
      invoice_type: 'VAT',
    })
    expect(fv.items).toHaveLength(2)
    expect(fv.items[0]).toMatchObject({ name: 'Montaż okien', quantity: 2, unit_price: 500, net: 1000, vat_rate: '23' })
  })
  it('korekta z numerem faktury korygowanej', () => {
    expect(r.invoices[1]).toMatchObject({ invoice_type: 'KOR', gross_amount: -123, corrected_number: 'FV/12/03/2025' })
  })
  it.skipIf(IS_UA)('zbiera nabywców bez powtórzeń, z adresem z najnowszej faktury z adresem', () => {
    expect(r.contractors).toHaveLength(1)
    expect(r.contractors[0]).toMatchObject({
      nip: '5260250274',
      address: 'ul. Polna 1',
      postal_code: '00-950',
      city: 'Warszawa',
    })
  })
})

describe('JPK_V7', () => {
  it('czyta faktury sprzedaży i pomija raporty kasowe', () => {
    const r = parseJpk(JPK_V7)
    expect(r.format).toBe('jpk_v7')
    expect(r.invoices).toHaveLength(1)
    expect(r.invoices[0]).toMatchObject({ number: '1/2025', net_amount: 300, vat_amount: 54, gross_amount: 354 })
  })
  it('odrzuca plik, który nie jest JPK', () => {
    expect(() => parseJpk('<faktury></faktury>')).toThrow()
  })
})

describe('CSV', () => {
  it.skipIf(IS_UA)('kontrahenci z eksportu (średnik, Windows-1250, cudzysłowy)', () => {
    const csv =
      'Nazwa;NIP;Ulica;Kod pocztowy;Miejscowość;E-mail;Telefon\r\n"Firma ""Łódź"" SA";PL5260250274;Piotrkowska 1;90-001;Łódź;Biuro@Firma.pl;600100200\r\nJan Nowak;;;;Kraków;zly-email;\r\n'
    const bytes = new Uint8Array(
      [...csv].map(
        ch =>
          (({ Ł: 0xa3, ł: 0xb3, ó: 0xf3, ś: 0x9c, ć: 0xe6, ź: 0x9f }) as Record<string, number>)[ch] ??
          ch.charCodeAt(0),
      ),
    )
    const rows = parseCsv(decodeText(bytes))
    const a = analyzeTable(rows)
    expect(a.dataset).toBe('contractors')
    const r = buildFromTable(rows, a, 'csv')
    expect(r.contractors).toHaveLength(2)
    expect(r.contractors[0]).toMatchObject({
      name: 'Firma "Łódź" SA',
      nip: '5260250274',
      city: 'Łódź',
      email: 'biuro@firma.pl',
      postal_code: '90-001',
    })
    expect(r.contractors[1].email).toBeNull()
  })
  it('lista faktur z polskimi kwotami i datami', () => {
    const csv =
      'Numer;Data wystawienia;Nabywca;NIP nabywcy;Wartość netto;Kwota VAT;Wartość brutto;Waluta\n1/01/2025;07.01.2025;ABC;526-025-02-74;"1 234,50";283,94;1 518,44;PLN\n2/01/2025;2025-01-09;XYZ;;100;;123;'
    const rows = parseCsv(csv)
    const a = analyzeTable(rows)
    expect(a.dataset).toBe('invoices')
    const r = buildFromTable(rows, a, 'csv')
    expect(r.invoices[0]).toMatchObject({
      number: '1/01/2025',
      issue_date: '2025-01-07',
      net_amount: 1234.5,
      vat_amount: 283.94,
      gross_amount: 1518.44,
      counterparty_nip: '5260250274',
    })
    expect(r.invoices[1]).toMatchObject({ vat_amount: 23, currency: 'UAH' })
  })
  it.skipIf(IS_UA)('produkty z ceną brutto przeliczoną na netto', () => {
    const rows = parseCsv(
      'Nazwa produktu,Jednostka,Cena brutto,Stawka VAT,PKWiU\nUsługa A,godz.,123,23%,62.01\nKsiążka,szt.,"10,50",5,',
    )
    const a = analyzeTable(rows)
    expect(a.dataset).toBe('products')
    const r = buildFromTable(rows, a, 'csv')
    expect(r.products[0]).toMatchObject({
      name: 'Usługa A',
      unit: 'godz.',
      net_price: 100,
      vat_rate: '23',
      pkwiu: '62.01',
    })
    expect(r.products[1]).toMatchObject({ net_price: 10, vat_rate: '5' })
  })
  it('brak wymaganych kolumn daje ostrzeżenie zamiast danych', () => {
    const rows = parseCsv('Coś;Innego\n1;2')
    const r = buildFromTable(rows, analyzeTable(rows, 'invoices'), 'csv')
    expect(r.invoices).toHaveLength(0)
    expect(r.warnings[0]).toMatch(/Nie znaleziono kolumn/)
  })
})

describe('XLSX', () => {
  it('czyta pierwszy arkusz ze wspólnymi tekstami i liczbami', () => {
    const files = {
      'xl/workbook.xml': strToU8(
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Klienci" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/sharedStrings.xml': strToU8(
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Nazwa</t></si><si><t>NIP</t></si><si><r><t>Firma </t></r><r><t>Ąę</t></r></si></sst>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="3"><c r="A3" t="s"><v>2</v></c><c r="C3"><v>45658</v></c></row></sheetData></worksheet>',
      ),
    }
    const rows = readXlsx(zipSync(files))
    expect(rows[0]).toEqual(['Nazwa', 'NIP'])
    expect(rows[1]).toEqual([])
    expect(rows[2]).toEqual(['Firma Ąę', null, 45658])
    expect(parseDate(45658)).toBe('2025-01-01')
  })
})

describe('pomocnicze', () => {
  it('kwoty', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56)
    expect(parseAmount('1,234.56')).toBe(1234.56)
    expect(parseAmount('-12,5 грн')).toBe(-12.5)
    expect(parseAmount('')).toBeNull()
  })
  it('daty', () => {
    expect(parseDate('7/3/2025')).toBe('2025-03-07')
    expect(parseDate('2025-02-30')).toBeNull()
  })
  it.skipIf(IS_UA)('NIP i stawki VAT', () => {
    expect(normalizeNip('PL 526-025-02-74')).toBe('5260250274')
    expect(normalizeNip('DE123')).toBeNull()
    expect(normalizeVatRate('23%')).toBe('23')
    expect(normalizeVatRate('0.08')).toBe('8')
    expect(normalizeVatRate('0')).toBe('0 KR')
    expect(normalizeVatRate('zw.')).toBe('zw')
    expect(normalizeVatRate('np.')).toBe('np I')
    expect(normalizeVatRate('17')).toBeNull()
  })
  it('adres jednolinijkowy', () => {
    expect(splitAddress('00-950 Warszawa, ul. Polna 1')).toEqual({
      address: 'ul. Polna 1',
      postal_code: '00-950',
      city: 'Warszawa',
    })
  })
})

describe('walidacja po stronie serwera', () => {
  it('odrzuca złe faktury, poprawia walutę i rodzaj', () => {
    const { ok, invalid } = sanitizeList(
      [
        {
          number: 'A/1',
          issue_date: '2025-01-01',
          net_amount: 1,
          vat_amount: 0,
          gross_amount: 1,
          currency: 'zł',
          invoice_type: 'XYZ',
        },
        { number: '', issue_date: '2025-01-01', net_amount: 1, vat_amount: 0, gross_amount: 1 },
        { number: 'A/2', issue_date: '01.01.2025', net_amount: 1, vat_amount: 0, gross_amount: 1 },
      ],
      invoiceSchema,
      (_r, i) => String(i),
    )
    expect(ok).toHaveLength(1)
    expect(ok[0]).toMatchObject({ currency: 'UAH', invoice_type: 'VAT', items: [] })
    expect(invalid.map(i => i.ref)).toEqual(['1', '2'])
  })
  it.skipIf(IS_UA)('kontrahent: NIP normalizowany, zły e-mail usuwany', () => {
    const { ok } = sanitizeList(
      [{ name: 'X', nip: 'PL5260250274', email: 'nie-mail', country: 'PL' }],
      contractorSchema,
      () => '',
    )
    expect(ok[0]).toMatchObject({ nip: '5260250274', email: null })
  })
  it('produkt: nieznana stawka VAT → null (domyślna 23 przy zapisie)', () => {
    const { ok } = sanitizeList(
      [{ name: 'P', kind: 'x', vat_rate: '17', currency: 'UAH', net_price: 5 }],
      productSchema,
      () => '',
    )
    expect(ok[0]).toMatchObject({ kind: 'service', vat_rate: null, net_price: 5 })
  })
  it('uzupełnia tylko puste pola istniejącego kontrahenta', () => {
    const patch = contractorPatch(
      { address: 'ul. A 1', email: null, city: 'Kraków' },
      {
        name: 'X',
        nip: null,
        tax_id: null,
        address: 'ul. B 2',
        postal_code: '30-001',
        city: 'Kraków',
        country: 'PL',
        email: 'a@b.pl',
        phone: null,
      },
    )
    expect(patch).toEqual({ email: 'a@b.pl', postal_code: '30-001' })
  })
})

describe('migracja 025', () => {
  const root = path.resolve(__dirname, '..')
  const sql = fs.readFileSync(path.join(root, 'scripts/025-import-z-innego-programu.sql'), 'utf8')
  const rollback = fs.readFileSync(path.join(root, 'scripts/025-import-z-innego-programu-ROLLBACK.sql'), 'utf8')
  it.each(['archived_invoices', 'invoice_contractors'])('tworzy %s z RLS i ma ją w rollbacku', t => {
    expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${t} (`)
    expect(rollback).toContain(`DROP TABLE IF EXISTS public.${t};`)
  })
  it('trasy importu używają tylko tabel z migracji albo istniejących', () => {
    const src = ['app/api/invoicing/import/route.ts', 'app/api/invoicing/archive/route.ts']
      .map(f => fs.readFileSync(path.join(root, f), 'utf8'))
      .join('\n')
    const used = new Set([...src.matchAll(/\.from\(['"]([a-z_0-9]+)['"]\)/g)].map(m => m[1]))
    for (const t of used)
      expect([
        'archived_invoices',
        'invoice_contractors',
        'sales_invoice_payments',
        'sales_invoices',
        'ksef_imported_invoices',
        'invoice_products',
      ]).toContain(t)
  })
})
