import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'fs'
import crypto from 'crypto'
import {
  DEFAULT_PRINT_TEMPLATE,
  LEGACY_PRINT_TEMPLATE,
  PRINT_TEMPLATES,
  invoiceLogo,
  invoicePrintTemplate,
} from '@/lib/invoicing/print-template'
import { logoHash } from '@/lib/invoicing/print-snapshot'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'

const LOGO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const invoice = (over: Partial<SalesInvoice> = {}): SalesInvoice =>
  ({
    id: 'i1',
    company_id: 'c1',
    kind: 'VAT',
    status: 'issued',
    number: 'FV/1/12/2026',
    issue_date: '2026-12-01',
    sale_date: '2026-12-01',
    due_date: '2026-12-15',
    buyer_name: 'OBE Sp. z o.o.',
    buyer_nip: '5260250274',
    buyer_id_type: 'NIP',
    seller: { name: 'Firma', nip: '5260250274', address: 'ul. Prosta 1, 00-001 Warszawa' },
    currency: 'PLN',
    net_total: 100,
    vat_total: 23,
    gross_total: 123,
    paid_amount: 0,
    payment_status: 'unpaid',
    payment_method: 'transfer',
    ksef_status: 'not_sent',
    calc_from: 'net',
    vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }],
    ...over,
  }) as unknown as SalesInvoice

const items: SalesInvoiceItem[] = [
  {
    id: 'a',
    position: 1,
    is_before: false,
    name: 'Usługa',
    unit: 'szt.',
    quantity: 1,
    unit_price: 100,
    vat_rate: '23',
    net: 100,
    vat: 23,
    gross: 123,
  } as unknown as SalesInvoiceItem,
]

const render = (inv: SalesInvoice) => renderToStaticMarkup(createElement(InvoicePreview, { invoice: inv, items }))

describe('szablon faktury zapisany przy fakturze', () => {
  it('nowa faktura dostaje szablon domyślny, zapisany szablon zostaje', () => {
    expect(invoicePrintTemplate({ status: 'draft' })).toBe(DEFAULT_PRINT_TEMPLATE)
    expect(invoicePrintTemplate({ status: 'issued', print_template: 'premium-1' })).toBe('premium-1')
  })

  it('stara faktura bez zapisu: szablon z chwili wdrożenia, nie uproszczony układ', () => {
    expect(invoicePrintTemplate({ status: 'issued', print_template: null })).toBe(LEGACY_PRINT_TEMPLATE)
    expect(invoicePrintTemplate({ status: 'issued', print_template: 'nieznany' })).toBe(LEGACY_PRINT_TEMPLATE)
    expect(Object.keys(PRINT_TEMPLATES)).toContain(LEGACY_PRINT_TEMPLATE)
  })

  it('logo: zapisane przy wystawieniu wygrywa z bieżącym; bez zapisu bieżące', () => {
    expect(invoiceLogo({ print_template: 'premium-1' }, 'stare', 'nowe')).toBe('stare')
    expect(invoiceLogo({ print_template: 'premium-1' }, null, 'nowe')).toBeNull() // bez logo w dniu wystawienia
    expect(invoiceLogo({ print_template: null }, null, 'nowe')).toBe('nowe')
  })

  it('skrót logo jak md5(logo_data) w migracji', () => {
    expect(logoHash(LOGO)).toBe(crypto.createHash('md5').update(LOGO).digest('hex'))
    expect(logoHash(LOGO)).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('każdy dostępny szablon rysuje pełną fakturę', () => {
  for (const key of Object.keys(PRINT_TEMPLATES)) {
    it(`szablon ${key}: logo, kolory, tabela i dane`, () => {
      const html = render(invoice({ print_template: key, seller_logo: LOGO }))
      expect(html).toContain(`data-print-template="${key}"`)
      expect(html).toContain(LOGO) // logo
      expect(html).toContain('bg-[#0b1f3a]') // granatowy pasek i nagłówek tabeli
      expect(html).toContain('border-[#b08d57]') // złote linie
      expect(html).toContain('<thead>') // układ tabeli pozycji
      expect(html).toContain('tabular-nums')
      expect(html).toContain('FV/1/12/2026')
      expect(html).toContain('OBE Sp. z o.o.')
      expect(html).toContain('Usługa')
    })
  }

  it('faktura sprzed zapisu szablonu wygląda tak samo jak z zapisanym szablonem z wdrożenia', () => {
    const legacy = render(invoice({ print_template: null, seller_logo: LOGO }))
    const saved = render(invoice({ print_template: LEGACY_PRINT_TEMPLATE, seller_logo: LOGO }))
    expect(legacy).toBe(saved)
  })

  it('kody QR rysowane po chwili są oznaczone, żeby PDF na nie poczekał', () => {
    const html = render(
      invoice({
        ksef_status: 'accepted',
        ksef_number: '5260250274-20261201-ABCDEF-12',
        ksef_qr_url: 'https://qr-test.ksef.mf.gov.pl/x',
      } as Partial<SalesInvoice>),
    )
    expect(html).toContain('data-render-pending')
  })
})

describe('podgląd, PDF i link dla klienta używają tego samego mechanizmu', () => {
  const src = (p: string) => readFileSync(p, 'utf8')
  it('strona faktury, link /f/… i widok protokolanta rysują InvoicePreview i PDF z tego samego elementu', () => {
    for (const p of [
      'app/(dashboard)/invoices/sales/[id]/page.tsx',
      'app/f/[token]/page.tsx',
      'app/protokolant/[id]/faktura/page.tsx',
    ]) {
      expect(src(p)).toContain('<InvoicePreview')
      expect(src(p)).toMatch(/downloadElementPdf|PrintPdfButtons/)
    }
  })

  it('faktura z aplikacji otwarta z listy KSeF przechodzi do oryginału, nie do uproszczonej wizualizacji', () => {
    expect(src('app/api/ksef/inbox/[id]/route.ts')).toContain('app_invoice_id')
    expect(src('app/(dashboard)/ksef/[id]/page.tsx')).toContain('/invoices/sales/${m.app_invoice_id}')
  })

  it('PDF faktury zawsze w szerokości A4 i po dorysowaniu logo i kodów QR', () => {
    const pdf = src('lib/invoicing/element-pdf.ts')
    expect(pdf).toContain("'210mm'")
    expect(pdf).toContain('data-render-pending')
  })
})
