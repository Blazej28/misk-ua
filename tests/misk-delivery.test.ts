import { describe, expect, it } from 'vitest'
import {
  buyerIdentifiers,
  companyIdentifiers,
  isDeliverable,
  isMiskKsefNumber,
  miskKsefNumber,
  outsideKsef,
  paidOnIssue,
  purchaseData,
  readingFromSales,
  untouched,
} from '@/lib/invoicing/misk-delivery-core'

describe('faktury między firmami w MiSK', () => {
  it('numer techniczny MISK- odróżnia fakturę od numeru KSeF', () => {
    const n = miskKsefNumber('11111111-2222-3333-4444-555555555555')
    expect(n).toBe('MISK-11111111-2222-3333-4444-555555555555')
    expect(isMiskKsefNumber(n)).toBe(true)
    expect(isMiskKsefNumber('7712928529-20261210-0123456789AB-CD')).toBe(false)
    expect(outsideKsef('misk')).toBe(true)
    expect(outsideKsef('photo')).toBe(true)
    expect(outsideKsef('ksef')).toBe(false)
  })

  it('покупець за ЄДРПОУ / РНОКПП (без іноземних)', () => {
    expect(buyerIdentifiers({ buyer_id_type: 'OTHER', buyer_tax_id: '12345678' })).toEqual(['12345678'])
    expect(buyerIdentifiers({ buyer_id_type: 'OTHER', buyer_tax_id: '1234567890' })).toEqual(['1234567890'])
    expect(buyerIdentifiers({ buyer_id_type: 'EU', buyer_tax_id: '12345678' })).toEqual([])
    expect(buyerIdentifiers({ buyer_id_type: 'NONE', buyer_tax_id: null })).toEqual([])
    expect(companyIdentifiers({ nip: '12345678', regon: null })).toEqual(['12345678'])
  })

  it('dostarczamy tylko wystawione faktury z numerem, bez proform', () => {
    expect(isDeliverable({ status: 'issued', kind: 'VAT', number: 'FV/1/2026' })).toBe(true)
    expect(isDeliverable({ status: 'paid', kind: 'KOR', number: 'KOR/1/2026' })).toBe(true)
    expect(isDeliverable({ status: 'draft', kind: 'VAT', number: null })).toBe(false)
    expect(isDeliverable({ status: 'issued', kind: 'PRO', number: 'PRO/1/2026' })).toBe(false)
    expect(isDeliverable({ status: 'cancelled', kind: 'VAT', number: 'FV/2/2026' })).toBe(false)
  })

  it('dane faktury do Zakupów nabywcy', () => {
    const d = purchaseData(
      {
        id: 'x',
        company_id: 'a',
        kind: 'KOR',
        status: 'issued',
        number: 'KOR/3/2026',
        issue_date: '2026-12-10',
        sale_date: '2026-12-09',
        due_date: '2026-12-24',
        currency: null,
        net_total: '-100',
        vat_total: '-23',
        gross_total: '-123',
        payment_status: 'unpaid',
        buyer_name: 'B sp. z o.o.',
      },
      'A Sp. z o.o.',
      '604-022-65-58',
      { name: 'B', nip: '7712928529' },
    )
    expect(d).toMatchObject({
      invoice_number: 'KOR/3/2026',
      seller_nip: '6040226558',
      seller_name: 'A Sp. z o.o.',
      gross_amount: -123,
      currency: 'UAH',
      invoice_type: 'KOR',
      due_date: '2026-12-24',
    })
    expect(paidOnIssue({ status: 'issued', payment_status: 'paid' })).toBe(true)
    expect(paidOnIssue({ status: 'issued', payment_status: 'unpaid' })).toBe(false)
  })

  it('nietknięta u nabywcy = można zaktualizować albo usunąć po anulowaniu', () => {
    expect(untouched({ origin: 'misk', booking_type: 'none', payment_status: 'unpaid', review_status: 'new' }, 0)).toBe(
      true,
    )
    expect(untouched({ origin: 'misk', booking_type: 'cost', payment_status: 'unpaid', review_status: 'new' }, 0)).toBe(
      false,
    )
    expect(untouched({ origin: 'misk', booking_type: 'none', payment_status: 'unpaid', review_status: 'new' }, 1)).toBe(
      false,
    )
    expect(untouched({ origin: 'misk', booking_type: 'none', payment_status: 'paid', review_status: 'new' }, 0)).toBe(
      false,
    )
    expect(
      untouched({ origin: 'misk', booking_type: 'none', payment_status: 'unpaid', review_status: 'accepted' }, 0),
    ).toBe(false)
    expect(untouched({ origin: 'ksef', booking_type: 'none', payment_status: 'unpaid', review_status: 'new' }, 0)).toBe(
      false,
    )
  })

  it('odczyt z faktury sprzedaży do podglądu w Zakupach (pozycje, korekta, rachunek)', () => {
    const inv = {
      id: 'x',
      company_id: 'a',
      kind: 'VAT',
      status: 'issued',
      number: 'FV/9/2026',
      issue_date: '2026-12-10',
      sale_date: null,
      due_date: '2026-12-24',
      currency: 'PLN',
      net_total: 200,
      vat_total: 46,
      gross_total: 246,
      payment_status: 'unpaid',
      bank_account: '12 3456',
      corrected_number: null,
    }
    const o = {
      sellerName: 'A',
      sellerNip: '6040226558',
      buyerName: 'B',
      buyerNip: '7712928529',
      correctionLine: (nr: string | null) => `Korekta ${nr}`,
      accountLabel: 'Rachunek',
    }
    const r = readingFromSales(
      inv,
      [{ name: 'Usługa', unit: 'h', quantity: 2, vat_rate: '23', net: 200, vat: 46, gross: 246 }],
      o,
    )
    expect(r.lines).toHaveLength(1)
    expect(r.lines[0]).toMatchObject({ name: 'Usługa', quantity: 2, unitNet: 100, rate: '23' })
    expect(r.dueDate).toBe('2026-12-24')
    expect(r.summary).toBe('Rachunek: 12 3456')
    const k = readingFromSales(
      {
        ...inv,
        kind: 'KOR',
        number: 'KOR/1',
        corrected_number: 'FV/9/2026',
        net_total: -100,
        vat_total: -23,
        gross_total: -123,
      },
      [
        { name: 'Usługa', unit: 'h', quantity: 2, vat_rate: '23', net: 200, vat: 46, gross: 246, is_before: true },
        { name: 'Usługa', unit: 'h', quantity: 1, vat_rate: '23', net: 100, vat: 23, gross: 123 },
      ],
      o,
    )
    expect(k.lines).toEqual([expect.objectContaining({ name: 'Korekta FV/9/2026', gross: -123, rate: '23' })])
  })
})
