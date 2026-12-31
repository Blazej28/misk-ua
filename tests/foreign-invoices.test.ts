import { describe, it, expect } from 'vitest'
import {
  classificationFingerprint,
  classifyTransaction,
  suggestTransaction,
  type ClassificationInput,
} from '@/lib/invoicing/foreign-trade'
import { FT_ANNOTATIONS, FT_T } from '@/lib/invoicing/foreign-trade-country'
import { parseViesResponse, splitVatNumber } from '@/lib/invoicing/vies'
import { fxSettlement } from '@/lib/invoicing/fx-settlement'
import { amountInWordsIn, docBi, docLang, docLocale, docMain, docSecond } from '@/lib/invoicing/bilingual'
import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'

/**
 * Wersja UA: Ukraina poza UE – brak WDT i odwrotnego obciążenia; nabywca zagraniczny = nierezydent
 * (eksport towarów 0% wg ст. 195 ПКУ, usługa nierezydentowi „не обʼєкт” wg п. 186.3 ПКУ). Bez KSeF.
 */
const de = (o: Partial<ClassificationInput> = {}): ClassificationInput => ({
  buyer_country: 'DE',
  buyer_id_type: 'UE',
  buyer_eu_code: 'DE',
  buyer_tax_id: '811569869',
  items: [{ vat_rate: '0 EX', kind: 'product' }],
  ...o,
})

describe('rodzaj transakcji i stawka 0% (UA)', () => {
  it('nabywca z zagranicy nie dostaje 0% automatycznie: bez rodzaju transakcji błąd', () => {
    const c = classifyTransaction(de())
    expect(c.type).toBeNull()
    expect(c.errors).toContain(FT_T.chooseType)
  })
  it('podpowiedź: towary dla nierezydenta (także z UE) → eksport, usługi → послуга нерезиденту, krajowy → krajowa', () => {
    expect(suggestTransaction(de())).toBe('export')
    expect(suggestTransaction(de({ items: [{ vat_rate: 'np I', kind: 'service' }] }))).toBe('services_non_eu')
    expect(
      suggestTransaction({
        buyer_country: 'US',
        buyer_id_type: 'OTHER',
        buyer_tax_id: '12',
        items: [{ vat_rate: '0 EX', kind: 'product' }],
      }),
    ).toBe('export')
    expect(suggestTransaction({ buyer_country: 'UA', buyer_id_type: 'NIP', items: [{ vat_rate: '20' }] })).toBe(
      'domestic',
    )
    expect(suggestTransaction(de({ items: [{ vat_rate: '20' }] }))).toBeNull()
  })
  it('eksport do firmy z UE: 0% z adnotacją ст. 195 i warunkiem wywozu', () => {
    const c = classifyTransaction(de({ transaction_type: 'export' }))
    expect(c.errors).toEqual([])
    expect(c.annotations).toEqual([FT_ANNOTATIONS.export])
    expect(c.warnings).toContain(FT_T.reasonExportDocs)
    expect(c.reverseCharge).toBe(false)
  })
  it('WDT i usługi UE nie istnieją w UA: błąd', () => {
    expect(
      classifyTransaction(de({ transaction_type: 'wdt', items: [{ vat_rate: '0 WDT', kind: 'product' }] })).errors,
    ).toContain(FT_T.wdtBuyerEu)
    expect(
      classifyTransaction(de({ transaction_type: 'services_eu', items: [{ vat_rate: 'np II', kind: 'service' }] }))
        .errors,
    ).toContain(FT_T.servicesEuBuyer)
  })
  it('usługa nierezydentowi: „не обʼєкт”, bez odwrotnego obciążenia; eksport dla nabywcy z Ukrainy = błąd', () => {
    const ok = classifyTransaction(
      de({ transaction_type: 'services_non_eu', items: [{ vat_rate: 'np I', kind: 'service' }] }),
    )
    expect(ok.errors).toEqual([])
    expect(ok.reverseCharge).toBe(false)
    expect(ok.annotations).toEqual([FT_ANNOTATIONS.services_non_eu])
    const ua = classifyTransaction({
      buyer_country: 'UA',
      buyer_id_type: 'NIP',
      buyer_tax_id: '12345678',
      transaction_type: 'export',
      items: [{ vat_rate: '0 EX', kind: 'product' }],
    })
    expect(ua.errors).toContain(FT_T.exportOutsideEu)
  })
  it('0% razem ze stawką krajową i niepotwierdzony VIES nabywcy z UE: do potwierdzenia', () => {
    const c = classifyTransaction(
      de({
        transaction_type: 'export',
        vies_status: 'invalid',
        items: [
          { vat_rate: '0 EX', kind: 'product' },
          { vat_rate: '20', kind: 'product' },
        ],
      }),
    )
    expect(c.needsConfirmation).toBe(true)
    expect(c.reasons).toContain(FT_T.reasonMixedRates)
  })
})

describe('wystawienie: buildInvoice pilnuje klasyfikacji (UA)', () => {
  const input = (o: Partial<InvoiceInput> = {}): InvoiceInput => ({
    company_id: 'c',
    issue_date: '2026-12-08',
    sale_date: '2026-12-08',
    currency: 'EUR',
    exchange_rate: 48.1234,
    exchange_rate_date: '2026-12-08',
    exchange_rate_table: 'НБУ 08.12.2026',
    exchange_rate_source: 'nbu',
    buyer_id_type: 'OTHER',
    buyer_tax_id: '811569869',
    buyer_name: 'Müller GmbH',
    buyer_country: 'DE',
    items: [{ name: 'Sonnenblumenöl', quantity: 10, unit_price: 200, vat_rate: '0 EX', supply_kind: 'product' }],
    ...o,
  })
  it('bez rodzaju – nie wystawi; szkic zapisze', () => {
    const r = buildInvoice(input(), true)
    expect('errors' in r && r.errors[0]).toBe(FT_T.chooseType)
    expect('row' in buildInvoice(input(), false)).toBe(true)
  })
  it('eksport: wystawia z kursem НБУ i źródłem; inny rodzaj niż podpowiedź wymaga potwierdzenia', () => {
    const ok = buildInvoice(input({ transaction_type: 'export' }), true)
    expect('row' in ok).toBe(true)
    if ('row' in ok) {
      expect(ok.row.transaction_type).toBe('export')
      expect(ok.row.exchange_rate_source).toBe('nbu')
      expect(ok.row.vat_total).toBe(0)
    }
    const i = input({
      transaction_type: 'services_non_eu',
      items: [{ name: 'Olej', quantity: 1, unit_price: 100, vat_rate: 'np I', supply_kind: 'product' }],
    })
    const r = buildInvoice(i, true)
    expect('errors' in r && r.errors[0]).toContain(FT_T.needsConfirmation)
    const fp = classificationFingerprint({ ...i, items: [{ vat_rate: 'np I', kind: 'product' }] })
    expect(
      'row' in
        buildInvoice(
          { ...i, classification_fingerprint: fp, classification_confirmed_at: '2026-12-08T10:00:00Z' },
          true,
        ),
    ).toBe(true)
  })
})

describe('VIES', () => {
  it('rozdziela numer i kod kraju (Grecja = EL)', () => {
    expect(splitVatNumber('DE', 'DE 811 569 869')).toEqual({ cc: 'DE', num: '811569869' })
    expect(splitVatNumber('GR', '123456789')).toEqual({ cc: 'EL', num: '123456789' })
    expect(splitVatNumber(null, 'FR40303265045')).toEqual({ cc: 'FR', num: '40303265045' })
    expect(splitVatNumber('DE', '')).toBeNull()
  })
  it('odpowiedź VIES: aktywny z numerem konsultacji, nieaktywny, niedostępny', () => {
    const v = parseViesResponse(
      { valid: true, name: 'MUSTER GMBH', address: 'STR 1\n10115 BERLIN', requestIdentifier: 'WAPIAAAAZ1' },
      'DE',
      '811569869',
    )
    expect(v).toMatchObject({
      status: 'valid',
      name: 'MUSTER GMBH',
      address: 'STR 1, 10115 BERLIN',
      requestId: 'WAPIAAAAZ1',
    })
    expect(parseViesResponse({ valid: false, name: '---' }, 'DE', '1').status).toBe('invalid')
    expect(parseViesResponse({ valid: false, userError: 'MS_UNAVAILABLE' }, 'DE', '1').status).toBe('unavailable')
  })
})

describe('rozliczenie walutowe', () => {
  it('różnice kursowe: wpłata po wyższym kursie = dodatnia, po niższym = ujemna', () => {
    const s = fxSettlement(4.25, [
      { amount: 1000, payment_date: '2026-12-20', exchange_rate: 4.3 },
      { amount: 500, payment_date: '2026-12-28', exchange_rate: 4.2 },
      { amount: 100, payment_date: '2026-12-29' },
    ])
    expect(s.rows[0].diff).toBe(50)
    expect(s.rows[1].diff).toBe(-25)
    expect(s.total).toBe(25)
    expect(s.missing).toBe(1)
  })
})

describe('rozliczenie walutowe', () => {
  it('różnice kursowe: wpłata po wyższym kursie = dodatnia, po niższym = ujemna', () => {
    const s = fxSettlement(4.25, [
      { amount: 1000, payment_date: '2026-12-20', exchange_rate: 4.3 },
      { amount: 500, payment_date: '2026-12-28', exchange_rate: 4.2 },
      { amount: 100, payment_date: '2026-12-29' },
    ])
    expect(s.rows[0].diff).toBe(50)
    expect(s.rows[1].diff).toBe(-25)
    expect(s.total).toBe(25)
    expect(s.missing).toBe(1)
  })
})

describe('język wydruku niezależny od języka aplikacji (UA)', () => {
  it('po ukraińsku, tylko po angielsku / niemiecku i dwujęzyczne UA/EN', () => {
    const en = docLang('en')
    expect(docMain('Sprzedawca', en)).toBe('Seller')
    expect(docSecond('Sprzedawca', en)).toBeNull()
    expect(docLocale(en)).toBe('en-GB')
    expect(docLocale(docLang('pl'))).toBe('uk-UA')
    expect(docBi('Sprzedawca', docLang('pl'))).toBe('Постачальник')
    expect(docBi('Sprzedawca', docLang('pl-en'))).toBe('Постачальник / Seller')
    expect(docBi('Faktura VAT', docLang('pl-de'))).toBe('Рахунок-фактура / Rechnung')
    expect(docMain(FT_ANNOTATIONS.export, en)).toContain('Export of goods')
    expect(docMain(FT_ANNOTATIONS.services_non_eu, docLang('de'))).toContain('nicht steuerbar')
    expect(amountInWordsIn(1234.5, 'USD', 'en')).toBe('one thousand two hundred thirty-four USD 50/100')
  })
})
