import { describe, expect, it } from 'vitest'
import { amountInWordsDe, biLabel, cleanInvoiceLanguage, numberToWordsDe, secondLanguage } from '@/lib/invoicing/bilingual'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { INVOICE_KIND_LABEL } from '@/components/invoicing/api'
import { VAT_RATES } from '@/lib/invoicing/vat'

describe('faktura dwujęzyczna', () => {
  it('język faktury: tylko pl albo pl-de', () => {
    expect(cleanInvoiceLanguage('pl-de')).toBe('pl-de')
    expect(cleanInvoiceLanguage('de')).toBe('pl')
    expect(secondLanguage('pl-de')).toBe('de')
    expect(secondLanguage(undefined)).toBeNull()
  })

  it('etykiety w obu językach, polski pierwszy', () => {
    expect(biLabel('Sprzedawca', 'de')).toBe('Sprzedawca / Verkäufer')
    expect(biLabel('Sprzedawca', null)).toBe('Sprzedawca')
    // Netto jest takie samo w obu językach – bez powtórzenia
    expect(biLabel('Netto', 'de')).toBe('Netto')
  })

  it('ma tłumaczenia rodzajów faktur, sposobów płatności i stawek VAT', () => {
    for (const l of Object.values(INVOICE_KIND_LABEL)) expect(biLabel(l, 'de')).toContain(' / ')
    for (const l of Object.values(PAYMENT_METHODS)) expect(biLabel(l, 'de')).toContain(' / ')
    for (const r of VAT_RATES) if (!/^\d+%$/.test(r.label) && !/^(4|3)%/.test(r.label)) expect(biLabel(r.label, 'de'), r.label).toContain(' / ')
  })

  it('kwota słownie po niemiecku', () => {
    expect(numberToWordsDe(0)).toBe('null')
    expect(numberToWordsDe(1)).toBe('eins')
    expect(numberToWordsDe(21)).toBe('einundzwanzig')
    expect(numberToWordsDe(101)).toBe('einhunderteins')
    expect(numberToWordsDe(1234)).toBe('eintausendzweihundertvierunddreißig')
    expect(numberToWordsDe(2000000)).toBe('zwei Millionen')
    expect(numberToWordsDe(1001001)).toBe('eine Million eintausendeins')
    expect(amountInWordsDe(1230.5, 'EUR')).toBe('eintausendzweihundertdreißig EUR 50/100')
  })
})
