import { describe, expect, it } from 'vitest'
import { authorshipShort, type SalesInvoiceListRow } from '@/components/invoicing/api'

const base = { id: '1', kind: 'VAT', number: null, issue_date: '2026-11-24' } as unknown as SalesInvoiceListRow

describe('authorshipShort', () => {
  it('szkic z protokołu: kto utworzył i kanał', () => {
    expect(authorshipShort({ ...base, status: 'draft', created_by_name: 'Anna Nowak', created_via: 'protocol' })).toBe(
      'Anna Nowak · z protokołu (MiSKa)',
    )
  })
  it('wystawiona przez kogoś innego: autor + wystawiający, ręczne bez dopisku kanału', () => {
    expect(
      authorshipShort({
        ...base,
        status: 'issued',
        created_by_name: 'Anna Nowak',
        issued_by_name: 'Jan Kowalski',
        created_via: 'app',
      }),
    ).toBe('Anna Nowak · wystawił(a): Jan Kowalski')
  })
  it('WhatsApp, ta sama osoba utworzyła i wystawiła', () => {
    expect(
      authorshipShort({
        ...base,
        status: 'issued',
        created_by_name: 'Anna Nowak',
        issued_by_name: 'Anna Nowak',
        created_via: 'whatsapp',
      }),
    ).toBe('Anna Nowak · z protokołu przez WhatsApp (MiSKa)')
  })
  it('faktura z KSeF: spoza aplikacji', () => {
    expect(authorshipShort({ ...base, status: 'issued', source: 'ksef' })).toBe('spoza aplikacji (pobrana z KSeF)')
  })
})
