import { describe, it, expect } from 'vitest'
import { cleanOfferItems, offerFieldsFromBody, offerNumber, parsePriceLine } from '@/lib/invoicing/offers'
import { moduleForPath } from '@/lib/modules'

describe('oferty i cennik usług', () => {
  it('liczy sumy z pozycji i pomija puste wiersze', () => {
    const r = offerFieldsFromBody({
      items: [
        { name: 'Układanie płytek', unit: 'm²', quantity: '10', unit_price: '120', discount_pct: '0', vat_rate: '8' },
        { name: '  ', unit: 'szt.', quantity: '1', unit_price: '5', vat_rate: '23' },
        { name: 'Montaż WC', unit: 'szt.', quantity: '1', unit_price: '450,00', discount_pct: '10', vat_rate: '23' },
      ],
    })
    if ('error' in r) throw new Error(String(r.error))
    expect((r.items as unknown[]).length).toBe(2)
    expect(Number(r.net_total)).toBe(1605)
    expect(Number(r.vat_total)).toBe(189.15)
    expect(Number(r.gross_total)).toBe(1794.15)
  })

  it('odrzuca złą stawkę VAT, ujemną cenę i zły status', () => {
    expect(cleanOfferItems([{ name: 'X', unit_price: '1', vat_rate: '17' }])).toHaveProperty('error')
    expect(cleanOfferItems([{ name: 'X', unit_price: '-1', vat_rate: '23' }])).toHaveProperty('error')
    expect(offerFieldsFromBody({ status: 'paid' })).toHaveProperty('error')
  })

  it('numeruje OF/n/rok', () => {
    expect(offerNumber(7, 2026)).toBe('OF/7/2026')
  })

  it('czyta wiersze wklejone z Excela i z notatek', () => {
    expect(parsePriceLine('Malowanie dwukrotne\tm²\t18,50\t8\tMalowanie')).toEqual({
      name: 'Malowanie dwukrotne',
      unit: 'm²',
      net_price: '18.50',
      vat_rate: '8',
      category: 'Malowanie',
    })
    expect(parsePriceLine('Montaż WC; szt.; 450 zł')).toMatchObject({
      name: 'Montaż WC',
      net_price: '450',
      vat_rate: '',
    })
    expect(parsePriceLine('sam tekst')).toBeNull()
  })

  it('strony ofert należą do modułu „Oferty”, cennik jest zawsze dostępny', () => {
    expect(moduleForPath('/invoices/offers/123/druk')).toBe('offers')
    expect(moduleForPath('/invoices/price-list')).toBeNull()
  })
})

describe('oferta z zapytania (AI)', async () => {
  const { toInquiryReading, xlsxText, docxText, inquiryMime, repairTruncatedJson } =
    await import('@/lib/invoicing/offer-ai')
  const { looksLikeOfferRequest } = await import('@/lib/invoicing/offers')
  const { zipSync, strToU8 } = await import('fflate')
  const catalog = [
    {
      id: 'u1',
      name: 'Układanie płytek ściennych',
      kind: 'service',
      unit: 'm²',
      net_price: 120,
      vat_rate: '8',
      currency: 'PLN',
      pkwiu: null,
      gtu: null,
      active: true,
    },
    {
      id: 'u2',
      name: 'Montaż WC podwieszanego',
      kind: 'service',
      unit: 'szt.',
      net_price: 450,
      vat_rate: '8',
      currency: 'PLN',
      pkwiu: null,
      gtu: null,
      active: true,
    },
  ] as never

  it('bierze ceny z cennika, a pozycje spoza cennika oznacza do wyceny', () => {
    const r = toInquiryReading(
      {
        is_inquiry: true,
        title: 'Łazienka',
        buyer: {
          name: 'Jan Kowalski',
          nip: '5260250274',
          address: null,
          postal_code: null,
          city: 'Gdańsk',
          email: 'jan@example.com',
          phone: null,
        },
        items: [
          { catalog: 'p1', name: 'płytki', unit: 'm2', quantity: 22.5, note: '2,5 × 9 mb' },
          { catalog: 'P2', name: 'WC', unit: 'szt', quantity: 1, note: null },
          { catalog: null, name: 'Montaż kabiny prysznicowej', unit: 'szt.', quantity: 1, note: null },
          { catalog: 'P99', name: '', unit: null, quantity: null, note: null },
        ],
        notes: null,
        missing: null,
        confidence: 0.8,
      },
      catalog,
      '5260250274',
    )
    expect(r.matched).toBe(2)
    expect(r.to_price).toBe(1)
    expect(r.items[0]).toMatchObject({
      product_id: 'u1',
      unit: 'm²',
      quantity: '22.5',
      unit_price: '120',
      vat_rate: '8',
    })
    expect(r.items[2]).toMatchObject({ product_id: null, unit_price: '0', vat_rate: '8' })
    expect(r.items[2].description).toMatch(/DO WYCENY/)
    // NIP naszej firmy nie trafia do klienta
    expect(r.buyer.nip).toBeNull()
  })

  it('czyta tekst z Excela i Worda', () => {
    const xlsx = zipSync({
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Malowanie</t></si><si><t>m2</t></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><v>45.5</v></c></row></sheetData></worksheet>',
      ),
    })
    expect(xlsxText(xlsx)).toBe('Malowanie\tm2\t45.5')
    const docx = zipSync({
      'word/document.xml': strToU8(
        '<w:document><w:body><w:p><w:r><w:t>Proszę o wycenę</w:t></w:r></w:p><w:p><w:r><w:t>łazienki &amp; WC</w:t></w:r></w:p></w:body></w:document>',
      ),
    })
    expect(docxText(docx)).toBe('Proszę o wycenę\nłazienki & WC')
  })

  it('czyta Excela z prefiksami tagów (eksport .NET) i nietypową nazwą arkusza', () => {
    const xlsx = zipSync({
      'xl/SharedStrings.xml': strToU8('<x:sst><x:si><x:r><x:t>Gres 60x60</x:t></x:r></x:si></x:sst>'),
      'xl/worksheets/arkusz_przedmiar.xml': strToU8(
        '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1"><x:v>12.300000000000001</x:v></x:c></x:row></x:sheetData></x:worksheet>',
      ),
    })
    expect(xlsxText(xlsx)).toBe('Gres 60x60\t12.3')
  })

  it('ratuje uciętą odpowiedź AI do ostatniej pełnej pozycji', () => {
    const cut =
      '{"is_inquiry":true,"title":"Gresy","items":[{"name":"Gres 60x60","quantity":120},{"name":"Cokół \\"x\\" {}","quantity":40},{"name":"Fuga'
    const r = repairTruncatedJson(cut) as { items: { name: string }[] }
    expect(r.items.map(i => i.name)).toEqual(['Gres 60x60', 'Cokół "x" {}'])
    expect(repairTruncatedJson('brak json')).toBeUndefined()
  })

  it('rozpoznaje typ pliku po rozszerzeniu i prośbę o ofertę', () => {
    expect(inquiryMime('application/octet-stream', 'przedmiar.XLSX')).toMatch(/spreadsheetml/)
    expect(inquiryMime('application/zip', 'x.zip')).toBeNull()
    expect(looksLikeOfferRequest('przygotuj oferte dla klienta')).toBe(true)
    expect(looksLikeOfferRequest('zrob wycene lazienki')).toBe(true)
    expect(looksLikeOfferRequest('zapytanie ofertowe od firmy x')).toBe(true)
    expect(looksLikeOfferRequest('ile vat do zaplaty')).toBe(false)
  })
})
