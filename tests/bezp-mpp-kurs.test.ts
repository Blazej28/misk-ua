import { describe, expect, it, vi } from 'vitest'

// Kurs НБУ z dnia operacji (п. 188.1 ПКУ); MPP nie dotyczy UA.

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { mppHint, rateDateError, rateReferenceDate } from '@/lib/invoicing/mpp-rate'

const eur = (over: Partial<InvoiceInput> = {}): InvoiceInput =>
  ({
    company_id: 'co-1',
    kind: 'VAT',
    issue_date: '2026-12-10',
    sale_date: '2026-12-08',
    currency: 'EUR',
    exchange_rate: 49.5,
    exchange_rate_date: '2026-12-08',
    exchange_rate_table: 'НБУ 08.12.2026',
    exchange_rate_source: 'nbu',
    buyer_id_type: 'NIP',
    buyer_nip: '14360570',
    buyer_name: 'Nabywca',
    transaction_type: 'domestic',
    classification_confirmed_at: new Date().toISOString(),
    items: [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '20' }],
    ...over,
  }) as InvoiceInput

const errorsOf = (input: InvoiceInput) => {
  const r = buildInvoice(input, true, { skipClassification: true })
  return 'errors' in r ? r.errors.join(' | ') : ''
}

describe('kurs НБУ przy wystawieniu faktury walutowej', () => {
  it('kurs z dnia operacji – wystawienie przechodzi', () => {
    expect(errorsOf(eur())).toBe('')
  })

  it('kurs z dnia po operacji (np. po zmianie daty) – błąd', () => {
    expect(errorsOf(eur({ exchange_rate_date: '2026-12-09' }))).toMatch(/Курс НБУ за 2026-12-09/)
    expect(errorsOf(eur({ sale_date: '2026-11-03' }))).toMatch(/не відповідає даті операції 2026-11-03/)
  })

  it('kurs wpisany ręcznie i korekta (kurs faktury pierwotnej) – bez tej kontroli', () => {
    expect(errorsOf(eur({ exchange_rate_source: 'manual', exchange_rate_date: '2026-12-09' }))).not.toMatch(/Курс НБУ/)
    expect(
      errorsOf(
        eur({ kind: 'KOR', corrected_invoice_id: 'orig-1', correction_reason: 'Rabat', sale_date: '2026-11-03' }),
      ),
    ).not.toMatch(/Курс НБУ/)
  })

  it('rateDateError: do 10 dni wstecz OK, starszy – błąd; rachunek przed dostawą = data rachunku', () => {
    expect(rateDateError({ rateDate: '2026-12-04', saleDate: '2026-12-07', issueDate: '2026-12-07' })).toBeNull()
    expect(rateDateError({ rateDate: '2026-11-20', saleDate: '2026-12-07', issueDate: '2026-12-07' })).toMatch(
      /Завантажте курс ще раз/,
    )
    expect(rateReferenceDate({ saleDate: '2026-12-20', issueDate: '2026-12-01' })).toBe('2026-12-01')
    expect(rateReferenceDate({ saleDate: '2026-11-27', issueDate: '2026-12-10' })).toBe('2026-11-27')
  })
})

it('MPP nie istnieje w UA: nigdy nie podpowiadamy', () => {
  expect(
    mppHint({ gross: 1e9, currency: 'UAH', rate: null, buyerIdType: 'NIP', buyerNip: '14360570', splitPayment: false }),
  ).toBeNull()
})
