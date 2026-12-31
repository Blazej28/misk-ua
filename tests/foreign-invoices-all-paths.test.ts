import { IS_UA } from '@/lib/country'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ai/private', () => ({ generateText: vi.fn() }))
vi.mock('@/lib/billing/usage', () => ({ recordAiTokens: vi.fn() }))

import { contentMime, invoiceFileType, isEInvoiceXml, sniffMime, xmlInvoiceText } from '@/lib/files/mime'
import { isUnknownBinary, mailReadableType, pickAttachments } from '@/lib/email/inbound-core'
import { PurchaseAi, toPurchaseReading } from '@/lib/documents/photo-purchase-core'
import { purchaseDoubts } from '@/lib/documents/late-period-core'
import { decide, parseJson, polishNip } from '@/lib/documents/analyze'

/**
 * Faktury zagraniczne każdą drogą: zdjęcie / skan, PDF, plik z portalu (Amazon, Google, Meta, AliExpress…),
 * e-faktura XML, mail i WhatsApp. Odczyt AI jest zastąpiony gotowym JSON-em, sprawdzamy wszystko wokół.
 */

const enc = (s: string) => new TextEncoder().encode(s)
const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)])
const PDF = enc('%PDF-1.7\n%âãÏÓ\n1 0 obj')
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const WEBP = enc('RIFF\x00\x00\x00\x00WEBPVP8 ')
const HEIC = new Uint8Array([0, 0, 0, 0x18, ...enc('ftypheic'), 0, 0, 0, 0])
const UBL = enc(
  '<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><cbc:ID>RE-2026-001</cbc:ID></Invoice>',
)
const CII = enc(
  '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"></rsm:CrossIndustryInvoice>',
)
const FATTURA = enc(
  '<?xml version="1.0"?><p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it"></p:FatturaElettronica>',
)
const OTHER_XML = enc('<?xml version="1.0"?><settings><theme>dark</theme></settings>')

const read = (json: unknown) => toPurchaseReading(PurchaseAi.parse(json), { ourNip: '5272000000' })

describe('typ pliku z zawartości (portale, maile, WhatsApp)', () => {
  it('rozpoznaje PDF, zdjęcia, HEIC i XML po bajtach', () => {
    expect(sniffMime(PDF)).toBe('application/pdf')
    expect(sniffMime(new Uint8Array([0x0a, 0x0d, ...PDF]))).toBe('application/pdf')
    expect(sniffMime(JPG)).toBe('image/jpeg')
    expect(sniffMime(PNG)).toBe('image/png')
    expect(sniffMime(WEBP)).toBe('image/webp')
    expect(sniffMime(HEIC)).toBe('image/heic')
    expect(sniffMime(UBL)).toBe('application/xml')
    expect(sniffMime(CII)).toBe('application/xml')
    expect(sniffMime(enc('PK\x03\x04'))).toBeNull()
    expect(sniffMime(new Uint8Array())).toBeNull()
  })

  it('ogólny albo błędny typ z portalu nie psuje odczytu', () => {
    const supported = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/xml']
    expect(contentMime('application/octet-stream', PDF, supported)).toBe('application/pdf')
    expect(contentMime('', JPG, supported)).toBe('image/jpeg')
    expect(contentMime('application/pdf', JPG, supported)).toBe('image/jpeg')
    expect(contentMime('text/xml', UBL, supported)).toBe('application/xml')
    expect(contentMime('image/jpg; name=x', new Uint8Array(4), supported)).toBe('image/jpeg')
  })

  it('e-faktury XML (UBL / Peppol, XRechnung, ZUGFeRD-CII, FatturaPA) tak, zwykły XML nie', () => {
    expect(isEInvoiceXml(UBL)).toBe(true)
    expect(isEInvoiceXml(CII)).toBe(true)
    expect(isEInvoiceXml(FATTURA)).toBe(true)
    expect(isEInvoiceXml(OTHER_XML)).toBe(false)
    expect(invoiceFileType('application/xml', UBL)).toBe('application/xml')
    expect(invoiceFileType('application/xml', OTHER_XML)).toBeNull()
    expect(invoiceFileType('application/octet-stream', PDF)).toBe('application/pdf')
    expect(invoiceFileType('', HEIC)).toBe('image/heic')
    expect(invoiceFileType('application/zip', enc('PK\x03\x04'))).toBeNull()
  })

  it('tekst e-faktury dla AI bez osadzonego PDF-a w base64', () => {
    const blob = 'A'.repeat(5000)
    const xml = enc(
      `<Invoice><cbc:ID>RE-1</cbc:ID>\n  <cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf">${blob}</cbc:EmbeddedDocumentBinaryObject></Invoice>`,
    )
    const t = xmlInvoiceText(xml)
    expect(t).toContain('<cbc:ID>RE-1</cbc:ID>')
    expect(t).toContain('[plik]')
    expect(t).not.toContain(blob)
  })
})

describe('faktury zagraniczne z maila', () => {
  it('załącznik z portalu bez rozszerzenia i z typem octet-stream jest pobierany i czytany po zawartości', () => {
    const picked = pickAttachments([
      { id: '1', filename: 'Rechnung_2026-12', content_type: 'application/octet-stream', size: 80_000 },
      { id: '2', filename: 'invoice.php', content_type: 'application/octet-stream' },
      { id: '3', filename: 'program.exe', content_type: 'application/octet-stream' },
      { id: '4', filename: 'xrechnung.xml', content_type: 'application/xml' },
    ])
    expect(picked.map(a => a.id)).toEqual(['1', '2', '4'])
    expect(isUnknownBinary({ filename: 'Rechnung_2026-12', content_type: 'application/octet-stream' })).toBe(true)
    expect(mailReadableType({ filename: 'Rechnung_2026-12', content_type: 'application/octet-stream' }, PDF)).toBe(
      'application/pdf',
    )
    expect(mailReadableType({ filename: 'invoice.php', content_type: 'application/octet-stream' }, JPG)).toBe(
      'image/jpeg',
    )
    expect(mailReadableType({ filename: 'xrechnung.xml', content_type: 'application/xml' }, UBL)).toBe(
      'application/xml',
    )
    expect(mailReadableType({ filename: 'config.xml', content_type: 'application/xml' }, OTHER_XML)).toBeNull()
    expect(mailReadableType({ filename: 'IMG_0001.HEIC', content_type: 'image/heic' }, HEIC)).toBeNull()
  })
})

describe('faktury z portali: VAT zagraniczny czy polski', () => {
  it.skipIf(IS_UA)('Amazon EU z polskim numerem VAT: zwykła faktura z polskim VAT 23% do odliczenia', () => {
    const r = read({
      number: 'PL5XYZ12345',
      issue_date: '2026-11-20',
      seller_name: 'Amazon EU S.à r.l., Oddział w Polsce',
      seller_country: 'LU',
      seller_vat_id: 'PL 525-268-46-75',
      prices: 'gross',
      currency: 'UAH',
      items: [{ name: 'Logitech MX Keys', quantity: 1, vat_rate: 23, value: 499 }],
      gross_total: 499,
      confidence: 0.97,
    })
    expect(r.foreign).toBe(false)
    expect(r.sellerNip).toBe('5252684675')
    expect(r.lines[0]).toMatchObject({ rate: '23', gross: 499, vat: 93.31 })
  })

  it('Google Ireland w UAH z odwrotnym obciążeniem: import usług, bez polskiego VAT', () => {
    const r = read({
      number: '5287654321',
      issue_date: '2026-11-30',
      seller_name: 'Google Ireland Limited',
      seller_country: 'IE',
      seller_vat_id: 'IE6388047V',
      reverse_charge: true,
      buyer_nip: 'PL5272000000',
      prices: 'net',
      currency: 'UAH',
      items: [{ name: 'Google Ads', quantity: 1, vat_rate: 0, value: 1520.4 }],
      gross_total: 1520.4,
      confidence: 0.96,
    })
    expect(r.foreign).toBe(true)
    expect(r.reverseCharge).toBe(true)
    expect([r.net, r.vat, r.gross]).toEqual([1520.4, 0, 1520.4])
    expect(r.buyerNip).toBe('5272000000')
    expect(r.note).toMatch(/ноземний рахунок/)
  })

  it('Meta „Receipt” w EUR bez kraju i numeru VAT, ale z walutą obcą: dokument zagraniczny', () => {
    const r = read({
      number: 'FBADS-123-456',
      issue_date: '2026-12-01',
      seller_name: 'Meta Platforms Ireland Ltd.',
      prices: 'gross',
      currency: 'EUR',
      items: [{ name: 'Ads', quantity: 1, value: 200 }],
      gross_total: 200,
    })
    expect(r.foreign).toBe(true)
    expect(r.lines[0].rate).toBe('np')
  })

  it('AliExpress z numerem IOSS i polskim VAT 23%: VAT nie do odliczenia, cała kwota w koszt', () => {
    const r = read({
      number: 'AE-2026-778',
      issue_date: '2026-11-15',
      seller_name: 'Alibaba.com Singapore E-Commerce Private Limited',
      seller_vat_id: 'IM7240000123',
      prices: 'net',
      currency: 'UAH',
      items: [{ name: 'Wiertła 10 szt.', quantity: 1, vat_rate: 23, value: 50 }],
      gross_total: 61.5,
    })
    expect(r.foreign).toBe(true)
    expect([r.vat, r.gross]).toEqual([0, 61.5])
  })

  it('stawka spoza polskich (21%) bez NIP-u sprzedawcy: zagraniczna, nawet bez kraju', () => {
    const r = read({
      number: 'INV-9',
      seller_name: 'Some Shop',
      prices: 'net',
      currency: 'UAH',
      items: [{ name: 'Usługa', quantity: 1, vat_rate: 21, value: 100 }],
      gross_total: 121,
    })
    expect(r.foreign).toBe(true)
    expect(r.gross).toBe(121)
  })

  it('nasz własny numer VAT wpisany przez AI jako numer sprzedawcy jest pomijany', () => {
    const r = read({
      seller_name: 'Hotel Am Markt GmbH',
      seller_country: 'DE',
      seller_vat_id: 'PL5272000000',
      prices: 'gross',
      currency: 'EUR',
      items: [{ name: 'Nocleg', value: 90, vat_rate: 7 }],
      gross_total: 90,
    })
    expect(r.foreign).toBe(true)
    expect(r.sellerVatId).toBeNull()
    expect(r.sellerNip).toBeNull()
  })

  it('polski paragon bez NIP-u w złotówkach zostaje polski', () => {
    const r = read({
      doc_kind: 'receipt',
      seller_name: 'Sklep ABC',
      prices: 'gross',
      currency: 'UAH',
      items: [{ name: 'Klej', vat_rate: 'A', value: 24.6 }],
      gross_total: 24.6,
    })
    expect(r.foreign).toBe(false)
    expect(r.lines[0]).toMatchObject({ rate: '20', vat: 4.1 })
  })
})

describe('wątpliwości i ocena dokumentu przy fakturze zagranicznej', () => {
  const base = {
    kind: 'invoice' as const,
    number: 'INV-1',
    issueDate: '2026-12-01',
    sellerNip: null,
    sellerName: 'Cloudsoft Ltd',
    lines: [{ gross: 100 }],
    net: 100,
    vat: 0,
    gross: 100,
    currency: 'UAH',
    confidence: 0.99,
    note: null,
  }
  it('zamiast polskiego NIP-u sprawdza numer VAT sprzedawcy', () => {
    expect(purchaseDoubts({ ...base, foreign: true, sellerVatId: 'IE6388047V' }, { today: '2026-12-04' })).toEqual([])
    expect(purchaseDoubts({ ...base, foreign: true, sellerVatId: null }, { today: '2026-12-04' })).toEqual([
      'Немає податкового номера іноземного продавця',
    ])
    expect(purchaseDoubts(base, { today: '2026-12-04' })).toEqual(['Немає коду продавця або він неправильний'])
  })

  it.skipIf(IS_UA)('NIP z numerem VAT „PL…” pasuje do firmy, numer VAT innego kraju nie jest NIP-em', () => {
    expect(polishNip('PL 527-200-00-00')).toBe('5272000000')
    expect(polishNip('SK2020123456')).toBe('')
    expect(polishNip('DE287654321')).toBe('')
    const ai = parseJson(
      '{"kind":"invoice","buyer_nip":"PL5272000000","seller_nip":"IE6388047V","company_role":"buyer","confidence":0.9}',
    )!
    expect(decide(ai, '5272000000')).toEqual({ verification: 'ok', note: 'NIP firmy jest na dokumencie' })
    // zagraniczny numer VAT nabywcy nie jest NIP firmy – przechodzi, gdy po stronie nabywcy jest jej nazwa
    const sk = parseJson(
      '{"kind":"invoice","buyer_nip":"SK2020123456","buyer_name":"Alfa sp. z o.o.","company_role":"buyer","confidence":0.9,"reason":"Firma jest nabywcą"}',
    )!
    expect(decide(sk, '5272000000', 'Alfa sp. z o.o.').verification).toBe('ok')
    expect(decide(sk, '5272000000', 'Beta Trans sp. z o.o.').verification).toBe('to_verify')
  })

  it('kwota w zapisie zagranicznym nie psuje całego odczytu dokumentu', () => {
    const ai = parseJson(
      '{"kind":"invoice","amount":"1.234,56 €","currency":"EUR","company_role":"buyer","confidence":0.9}',
    )!
    expect(ai).not.toBeNull()
    expect(ai.amount).toBe(1234.56)
    expect(parseJson('{"kind":"invoice","amount":"brak","company_role":"buyer","confidence":0.9}')!.amount).toBeNull()
  })
})
