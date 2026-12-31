import { describe, it, expect } from 'vitest'
import type { PdfItem } from '@/lib/pdf/text'
import { looksLikeRetention, parseInvoicePdf, splitPdfInvoices } from '@/lib/import/invoice-pdf'
import { invoiceSchema } from '@/lib/import/sanitize'

// Układ strony z fakturowo.pl („Pobierz ZIP”), pozycje jak z pdf.js (x od lewej, y od dołu)
const page = (
  number: string,
  opts: { paid?: string; left?: string; payDate?: string; counter?: string; title?: string } = {},
): PdfItem[] => {
  const it = (x: number, y: number, s: string): PdfItem => ({ x, y, s })
  const out = [
    it(402, 790, 'Miejsce wystawienia'),
    it(429, 775, 'Gdańsk'),
    it(409, 759, 'Data wystawienia'),
    it(422, 745, '02-09-2025'),
    it(413, 729, 'Data sprzedaży'),
    it(422, 715, '30-08-2025'),
    it(129, 685, 'Sprzedawca'),
    it(36, 671, 'PRZYKŁADOWA FIRMA SPÓŁKA Z OGRANICZONĄ'),
    it(36, 660, 'ODPOWIEDZIALNOŚCIĄ'),
    it(36, 648, 'NIP: 5260250274'),
    it(36, 637, 'ul. Prosta 2'),
    it(36, 625, '80-283 Gdańsk'),
    it(421, 685, 'Nabywca'),
    it(321, 671, 'BUDOWA TEST SPÓŁKA Z OGRANICZONĄ'),
    it(321, 660, 'ODPOWIEDZIALNOŚCIĄ'),
    it(321, 648, 'NIP: 9571070398'),
    it(321, 637, 'ul. Długa 16/1A'),
    it(321, 625, '80-251 Gdańsk'),
    it(208, 592, opts.title ?? `Faktura MPP ${number}`),
    it(232, 576, 'Mechanizm podzielonej płatności'),
    it(39, 548, 'Lp.'),
    it(94, 548, 'Nazwa towaru lub usługi'),
    it(240, 548, 'Jm.'),
    it(277, 548, 'Ilość'),
    it(312, 548, 'Cena netto'),
    it(372, 552, 'Wartość'),
    it(378, 544, 'netto'),
    it(422, 552, 'Stawka'),
    it(428, 544, 'VAT'),
    it(470, 552, 'Kwota'),
    it(474, 544, 'VAT'),
    it(518, 552, 'Wartość'),
    it(522, 544, 'brutto'),
    it(42, 529, '1'),
    it(62, 529, 'Wykonanie murowania ścian'),
    it(62, 518, 'działowych zgodnie z protokołem'),
    it(239, 529, 'usł.'),
    it(284, 529, '1'),
    it(310, 529, '90 579,87'),
    it(365, 529, '90 579,87'),
    it(429, 529, '8%'),
    it(462, 529, '7 246,39'),
    it(512, 529, '97 826,26'),
    it(328, 503, 'W tym'),
    it(365, 502, '90 579,87'),
    it(429, 502, '8%'),
    it(462, 502, '7 246,39'),
    it(512, 502, '97 826,26'),
    it(326, 487, 'Razem'),
    it(365, 486, '90 579,87'),
    it(462, 486, '7 246,39'),
    it(512, 486, '97 826,26'),
    it(35, 417, 'Sposób płatności'),
    it(119, 417, opts.paid ? 'zapłacono przelewem' : 'przelew w terminie 14 dni'),
    it(35, 399, 'Termin płatności'),
    it(119, 399, '24-09-2025'),
    it(34, 307, 'Uwagi:'),
    it(34, 290, 'Prace według protokołu nr 293276'),
    it(124, 227, 'Jan Kowalski'),
    it(88, 211, 'Podpis osoby upoważnionej do wystawienia'),
    it(34, 19, 'Fakturowo.pl'),
    it(547, 19, opts.counter ?? '1 / 1'),
  ]
  if (opts.paid) out.push(it(35, 453, 'Zapłacono'), it(93, 453, `${opts.paid} PLN`))
  if (opts.payDate) out.push(it(35, 435, 'Data płatności'), it(119, 435, opts.payDate))
  if (opts.left !== undefined) out.push(it(320, 453, 'Do zapłaty'), it(378, 453, `${opts.left} PLN`))
  return out
}

describe('faktury z PDF (fakturowo.pl)', () => {
  it('odczytuje fakturę z częściową zapłatą', () => {
    const [r] = parseInvoicePdf([
      page('FMPP/127/09/2025', { paid: '92 319,00', left: '5 507,26', payDate: '10-09-2025' }),
    ])
    expect(r.program).toBe('fakturowo.pl')
    expect(r.seller_nip).toBe('5260250274')
    const inv = r.invoice!
    expect(inv).toMatchObject({
      invoice_type: 'VAT',
      number: 'FMPP/127/09/2025',
      issue_date: '2025-09-02',
      sale_date: '2025-08-30',
      due_date: '2025-09-24',
      counterparty_name: 'BUDOWA TEST SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ',
      counterparty_nip: '9571070398',
      counterparty_address: 'ul. Długa 16/1A, 80-251 Gdańsk',
      net_amount: 90579.87,
      vat_amount: 7246.39,
      gross_amount: 97826.26,
      notes: 'Prace według protokołu nr 293276',
    })
    expect(inv.items).toEqual([
      {
        name: 'Wykonanie murowania ścian działowych zgodnie z protokołem',
        unit: 'usł.',
        quantity: 1,
        unit_price: 90579.87,
        net: 90579.87,
        vat_rate: null, // stawki 8% nie ma w Ukrainie
      },
    ])
    expect(inv.payment).toEqual({
      paid_amount: 92319,
      payment_date: '2025-09-10',
      remaining: 5507.26,
      method: 'transfer',
      retention_amount: 0,
    })
    expect(looksLikeRetention(inv.payment, inv.gross_amount)).toBe(true)
    expect(invoiceSchema.safeParse(inv).success).toBe(true)
  })

  it('bez „Zapłacono” faktura z fakturowo jest niezapłacona', () => {
    const inv = parseInvoicePdf([page('FMPP/1/09/2025')])[0].invoice!
    expect(inv.payment).toMatchObject({ paid_amount: 0, remaining: 97826.26 })
    expect(looksLikeRetention(inv.payment, inv.gross_amount)).toBe(false)
  })

  it('zapłacona w całości', () => {
    const inv = parseInvoicePdf([page('FMPP/2/09/2025', { paid: '97 826,26', left: '0,00', payDate: '20-09-2025' })])[0]
      .invoice!
    expect(inv.payment).toMatchObject({ paid_amount: 97826.26, remaining: 0, payment_date: '2025-09-20' })
  })

  it('pomija proformy i noty', () => {
    expect(parseInvoicePdf([page('FPPP/01/B/2023', { title: 'Faktura proforma FPPP/01/B/2023' })])[0].skip).toMatch(
      /proforma/,
    )
    expect(parseInvoicePdf([page('NOD/01/05/2025', { title: 'Nota odsetkowa NOD/01/05/2025' })])[0].skip).toMatch(
      /Nota/,
    )
  })

  it('dzieli jeden PDF z wieloma fakturami po licznikach stron', () => {
    const pages = [
      page('FMPP/3/09/2025', { counter: '1 / 2' }),
      [
        { x: 34, y: 19, s: 'Fakturowo.pl' },
        { x: 547, y: 19, s: '2 / 2' },
      ],
      page('FMPP/4/09/2025'),
    ]
    expect(splitPdfInvoices(pages).map(p => p.length)).toEqual([2, 1])
    expect(parseInvoicePdf(pages).map(r => r.invoice?.number)).toEqual(['FMPP/3/09/2025', 'FMPP/4/09/2025'])
  })
})

describe('migracja 071', () => {
  it('każda nowa kolumna ma wycofanie', async () => {
    const fs = await import('fs')
    const up = fs.readFileSync('scripts/071-historia-faktur-platnosci.sql', 'utf8')
    const down = fs.readFileSync('scripts/071-historia-faktur-platnosci-ROLLBACK.sql', 'utf8')
    const cols = [...up.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/g)].map(m => m[1])
    expect(cols.length).toBeGreaterThan(10)
    for (const c of cols) expect(down).toContain(`DROP COLUMN IF EXISTS ${c}`)
  })
})
