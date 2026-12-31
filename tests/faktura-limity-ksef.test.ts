import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/session', () => ({ getRequestUser: async () => ({ id: 'u1' }) }))

import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'

/**
 * Audyt od zera 18.12.2026 (warstwa 4, logika pieniędzy):
 * R6-FIN-01 – cena „NaN” zamieniała się w 0 i faktura za 0 грн dostawała numer,
 * R6-FIN-02 – nazwa pozycji 10 000 znaków przechodziła wystawienie, a KSeF (FA(3): P_7 ≤ 512) odrzuca
 * już ponumerowaną fakturę.
 */
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' })
const base = (over: Partial<InvoiceInput> = {}, item: Record<string, unknown> = {}): InvoiceInput =>
  ({
    company_id: 'c1',
    kind: 'VAT',
    issue_date: today,
    sale_date: today,
    currency: 'UAH',
    buyer_id_type: 'NIP',
    buyer_nip: '7010317790',
    buyer_name: 'Nabywca sp. z o.o.',
    items: [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '23', ...item }],
    ...over,
  }) as unknown as InvoiceInput

const errs = (r: ReturnType<typeof buildInvoice>) => ('errors' in r ? r.errors : [])

describe('faktura – wartości, które KSeF odrzuci albo które nie są liczbą', () => {
  it('cena i ilość bez cyfr to błąd (szkic i wystawienie)', () => {
    for (const forIssue of [false, true]) {
      expect(errs(buildInvoice(base({}, { unit_price: 'NaN' }), forIssue)).join()).toMatch(/cena musi być liczbą/)
      expect(errs(buildInvoice(base({}, { quantity: 'abc' }), forIssue)).join()).toMatch(/ilość musi być liczbą/)
      expect(errs(buildInvoice(base({}, { unit_price: Number.NaN }), forIssue)).join()).toMatch(/cena/)
    }
  })
  it('liczby zapisane po polsku nadal działają', () => {
    expect(errs(buildInvoice(base({}, { unit_price: '1 234,56', quantity: '2' }), true))).toEqual([])
    expect(errs(buildInvoice(base({}, { unit_price: '' }), false)).join()).not.toMatch(/liczbą/)
  })
  it('nazwa pozycji > 512 znaków blokuje wystawienie, szkic można zapisać', () => {
    const long = { name: 'X'.repeat(513) }
    expect(errs(buildInvoice(base({}, long), true)).join()).toMatch(/najwyżej 512 znaków/)
    expect(errs(buildInvoice(base({}, long), false))).toEqual([])
    expect(errs(buildInvoice(base({}, { name: 'X'.repeat(512) }), true))).toEqual([])
  })
  it('nazwa nabywcy > 512 i jednostka > 256 znaków blokują wystawienie', () => {
    expect(errs(buildInvoice(base({ buyer_name: 'N'.repeat(513) }), true)).join()).toMatch(/Nazwa nabywcy/)
    expect(errs(buildInvoice(base({}, { unit: 'j'.repeat(257) }), true)).join()).toMatch(/jednostka/)
  })
})
