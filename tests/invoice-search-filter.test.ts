import { describe, expect, it } from 'vitest'
import { invoiceSearchOr } from '@/lib/invoicing/search-filter'

const F = ['invoice_number', 'seller_name']
const N = ['seller_nip']

describe('invoiceSearchOr', () => {
  it('pusty tekst: brak filtra', () => {
    expect(invoiceSearchOr('  ', F, N)).toBeNull()
    expect(invoiceSearchOr('(),%', F, N)).toBeNull()
  })
  it('jedno słowo: szuka we wszystkich polach', () => {
    expect(invoiceSearchOr('Castorama', F, N)).toBe(
      'invoice_number.ilike.*Castorama*,seller_name.ilike.*Castorama*,seller_nip.ilike.*Castorama*',
    )
  })
  it('kilka słów: każde musi wystąpić', () => {
    expect(invoiceSearchOr('castorama polska', F, N)).toBe(
      'and(or(invoice_number.ilike.*castorama*,seller_name.ilike.*castorama*,seller_nip.ilike.*castorama*),or(invoice_number.ilike.*polska*,seller_name.ilike.*polska*,seller_nip.ilike.*polska*))',
    )
  })
  it('NIP z kreskami i PL: same cyfry', () => {
    expect(invoiceSearchOr('PL 526-104-08-28', F, N)).toBe(
      'invoice_number.ilike.*5261040828*,seller_name.ilike.*5261040828*,seller_nip.ilike.*5261040828*',
    )
  })
  it('znaki psujące filtr są pomijane', () => {
    expect(invoiceSearchOr('Budmat (Sp, z o.o.)', ['seller_name'], [])).toBe(
      'and(or(seller_name.ilike.*Budmat*),or(seller_name.ilike.*Sp*),or(seller_name.ilike.*z*),or(seller_name.ilike.*o.o.*))',
    )
  })
})
