import { describe, expect, it } from 'vitest'
import { linkLabel, normInvoiceNumber, numberSearchPart, sameInvoice } from '@/lib/documents/invoice-match-core'
import { photoWarnings, toPhotoInvoice, vatCode, PhotoAi, formatPhotoDraft } from '@/lib/invoicing/invoice-photo-core'
import { addressForm } from '@/lib/si-msk/address-form'
import { documentTypeFor } from '@/lib/documents/ingest'
import { buildSystemPrompt } from '@/lib/si-msk/scope'

describe('numer faktury', () => {
  it('ujednolica zapis', () => {
    expect(normInvoiceNumber('512/2026')).toBe('512/2026')
    expect(normInvoiceNumber('Nr 0512 / 2026')).toBe('512/2026')
    expect(normInvoiceNumber('FV-12-11-2026')).toBe('FV/12/11/2026')
    expect(normInvoiceNumber('')).toBeNull()
    expect(numberSearchPart('512/2026')).toBe('512')
    expect(numberSearchPart('FV/12/11/2026')).toBe('12')
  })
  it('ta sama faktura: numer + NIP albo kwota', () => {
    expect(
      sameInvoice(
        { number: '512/2026', nip: '7712682301', gross: 308.1 },
        { number: '512/2026', nip: '771-268-23-01', gross: 308.12 },
      ),
    ).toBe(true)
    expect(
      sameInvoice(
        { number: '512/2026', nip: '7712682301', gross: 308.1 },
        { number: '512/2026', nip: '7281014189', gross: 308.1 },
      ),
    ).toBe(false)
    expect(
      sameInvoice(
        { number: '517/2026', nip: null, gross: 835.54 },
        { number: '517/2026', nip: '7281014189', gross: 835.54 },
      ),
    ).toBe(true)
    expect(sameInvoice({ number: '517/2026', gross: 835.54 }, { number: '499/2026', gross: 835.54 })).toBe(false)
    // bez roku i bez NIP-u/kwoty – nie zgadujemy
    expect(sameInvoice({ number: '12' }, { number: '12' })).toBe(false)
    expect(sameInvoice({ number: '12/2026' }, { number: '12/2026' })).toBe(true)
  })
  it('etykiety powiązań', () => {
    expect(linkLabel({ duplicate: true })).toMatch(/dubel/)
    expect(linkLabel({ ksefNumber: '771-…' })).toMatch(/KSeF/)
    expect(linkLabel({})).toBeNull()
  })
})

describe('faktura sprzedaży ze zdjęcia', () => {
  const ai = PhotoAi.parse({
    is_invoice: true,
    number: '517/2026',
    issue_date: '2026-11-28',
    buyer_name: 'DARMAR Sp. z o.o.',
    buyer_nip: '728-101-41-89',
    payment_method: 'cash',
    prices: 'net',
    items: [
      { name: 'Bankietówki', unit: 'kg', quantity: 5, unit_price: 76.19, vat_rate: '20%', value: 380.95 },
      { name: 'Ciasta', unit: 'kg', quantity: '12,2', unit_price: 34, vat_rate: 20, value: 414.8 },
    ],
    gross_total: '954,90',
    confidence: 0.95,
  })
  it('czyta pozycje, oryginalny numer i gotówkę jako zapłaconą', () => {
    const p = toPhotoInvoice(ai, '7710105918')
    expect(p.number).toBe('517/2026')
    expect(p.buyerNip).toBe('7281014189')
    expect(p.paid).toBe(true)
    expect(p.items).toHaveLength(2)
    expect(p.items[1]).toMatchObject({ quantity: 12.2, unit_price: 34, vat_rate: '20' })
    expect(p.grossTotal).toBe(954.9)
  })
  it('nie bierze naszego NIP-u za nabywcę', () => {
    expect(toPhotoInvoice({ ...ai, buyer_nip: '7710105918' }, '7710105918').buyerNip).toBeNull()
  })
  it('stawki VAT', () => {
    expect(vatCode('7%')).toBe('7')
    expect(vatCode(0)).toBe('0')
    expect(vatCode('zw.')).toBe('zw')
    expect(vatCode(8)).toBeNull()
  })
  it('ostrzega o różnicy sumy i braku numeru', () => {
    const p = toPhotoInvoice({ ...ai, number: null }, null)
    const w = photoWarnings(p, 835.5)
    expect(w.join(' ')).toMatch(/numeru/)
    expect(w.join(' ')).toMatch(/różni się/)
  })
  it('podsumowanie na WhatsApp', () => {
    const t = formatPhotoDraft({
      number: '513/2026',
      buyerName: 'Sklep',
      buyerNip: null,
      gross: 1005.29,
      currency: 'PLN',
      issueDate: '2026-11-28',
      paymentMethod: 'cash',
      paid: true,
      warnings: [],
      link: 'https://x/y',
    })
    expect(t).toContain('513/2026')
    expect(t).toContain('gotówka, zapłacona')
  })
})

describe('rodzaj dokumentu z WhatsApp', () => {
  it('„wystaw faktury z załączników” przy naszej firmie jako sprzedawcy to sprzedaż, nie koszt', () => {
    expect(
      documentTypeFor({ kind: 'invoice', companyRole: 'seller' }, 'wystaw prosze wszystkie 6 faktur w programie'),
    ).toBe('sales_invoice')
    expect(documentTypeFor({ kind: 'invoice', companyRole: 'buyer' }, 'faktura za paliwo')).toBe('cost_invoice')
    expect(documentTypeFor({ kind: 'other', companyRole: 'unclear' }, 'faktura')).toBe('cost_invoice')
    expect(documentTypeFor({ kind: 'invoice', companyRole: 'seller' }, '')).toBe('sales_invoice')
  })
})

describe('MiSKa: forma grzecznościowa i właściciel', () => {
  it('forma z imienia', () => {
    expect(addressForm('Piotr Balczukiewicz')).toBe('Pan')
    expect(addressForm('Anna Kowalska')).toBe('Pani')
    expect(addressForm('Kuba Nowak')).toBe('Pan')
    expect(addressForm('Noemi X')).toBe('Pani')
    expect(addressForm('')).toBeNull()
    expect(addressForm('jan@x.pl')).toBeNull()
  })
  const base = {
    companyName: 'SMAKOL',
    isSuperAdmin: false,
    sections: ['sales', 'costs'] as const,
    dataBlock: '',
    today: '29 listopada 2026',
  }
  it('właściciel: bez „ta rola nie ma uprawnień”, forma Pan', () => {
    const s = buildSystemPrompt({
      ...base,
      sections: [...base.sections],
      role: 'company_owner',
      canInvoice: true,
      userName: 'Piotr Balczukiewicz',
      addressForm: 'Pan',
    })
    expect(s).toContain('To WŁAŚCICIEL firmy')
    expect(s).toContain('„widzi Pan”')
    expect(s).toContain('MA uprawnienia do faktur')
    expect(s).not.toContain('powiedz, że ta rola nie ma uprawnień do faktur')
  })
  it('nieznana płeć: bezosobowo', () => {
    const s = buildSystemPrompt({ ...base, sections: [...base.sections], role: 'accountant', addressForm: null })
    expect(s).toContain('nigdy nie zgaduj „Pan” / „Pani”')
    expect(s).toContain('ta rola nie ma uprawnień do faktur')
  })
})
