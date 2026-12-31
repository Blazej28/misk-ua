import { describe, expect, it } from 'vitest'
import {
  amountInWordsDe,
  amountInWordsIn,
  biLabel,
  cleanInvoiceLanguage,
  numberToWordsCs,
  numberToWordsDe,
  numberToWordsEn,
  secondLanguage,
  type SecondLanguage,
} from '@/lib/invoicing/bilingual'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { INVOICE_KIND_LABEL } from '@/components/invoicing/api'
import { VAT_RATES } from '@/lib/invoicing/vat'

describe('faktura dwujęzyczna', () => {
  it('język faktury: pl, en, de, pl-de, pl-en albo pl-cs', () => {
    expect(cleanInvoiceLanguage('pl-de')).toBe('pl-de')
    expect(cleanInvoiceLanguage('pl-en')).toBe('pl-en')
    expect(cleanInvoiceLanguage('pl-cs')).toBe('pl-cs')
    expect(cleanInvoiceLanguage('de')).toBe('de')
    expect(cleanInvoiceLanguage('fr')).toBe('pl')
    expect(secondLanguage('de')).toBeNull()
    expect(cleanInvoiceLanguage('pl-fr')).toBe('pl')
    expect(secondLanguage('pl-de')).toBe('de')
    expect(secondLanguage('pl-en')).toBe('en')
    expect(secondLanguage('pl-cs')).toBe('cs')
    expect(secondLanguage(undefined)).toBeNull()
  })

  it('etykiety w obu językach, polski pierwszy', () => {
    expect(biLabel('Sprzedawca', 'de')).toBe('Sprzedawca / Verkäufer')
    expect(biLabel('Sprzedawca', null)).toBe('Sprzedawca')
    // Netto jest takie samo w obu językach – bez powtórzenia
    expect(biLabel('Netto', 'de')).toBe('Netto')
  })

  it('etykiety po angielsku i czesku', () => {
    expect(biLabel('Sprzedawca', 'en')).toBe('Sprzedawca / Seller')
    expect(biLabel('Sprzedawca', 'cs')).toBe('Sprzedawca / Prodávající')
    expect(biLabel('Termin płatności', 'cs')).toBe('Termin płatności / Datum splatnosti')
    // VAT jest takie samo po angielsku – bez powtórzenia
    expect(biLabel('VAT', 'en')).toBe('VAT')
  })

  it('ma tłumaczenia rodzajów faktur, sposobów płatności i stawek VAT', () => {
    for (const lang of ['de', 'en', 'cs'] as SecondLanguage[]) {
      for (const l of Object.values(INVOICE_KIND_LABEL)) expect(biLabel(l, lang), `${lang}: ${l}`).toContain(' / ')
      for (const l of Object.values(PAYMENT_METHODS)) expect(biLabel(l, lang), `${lang}: ${l}`).toContain(' / ')
      for (const r of VAT_RATES)
        if (!/^\d+%$/.test(r.label) && !/^(4|3)%/.test(r.label))
          expect(biLabel(r.label, lang), `${lang}: ${r.label}`).toContain(' / ')
    }
  })

  it('kwota słownie po angielsku', () => {
    expect(numberToWordsEn(0)).toBe('zero')
    expect(numberToWordsEn(21)).toBe('twenty-one')
    expect(numberToWordsEn(101)).toBe('one hundred one')
    expect(numberToWordsEn(1234)).toBe('one thousand two hundred thirty-four')
    expect(numberToWordsEn(2000000)).toBe('two million')
    expect(amountInWordsIn(1230.5, 'EUR', 'en')).toBe('one thousand two hundred thirty EUR 50/100')
  })

  it('kwota słownie po czesku', () => {
    expect(numberToWordsCs(0)).toBe('nula')
    expect(numberToWordsCs(1)).toBe('jedna')
    expect(numberToWordsCs(2)).toBe('dva')
    expect(numberToWordsCs(21)).toBe('dvacet jedna')
    expect(numberToWordsCs(200)).toBe('dvě stě')
    expect(numberToWordsCs(1234)).toBe('jeden tisíc dvě stě třicet čtyři')
    expect(numberToWordsCs(3000)).toBe('tři tisíce')
    expect(numberToWordsCs(5500)).toBe('pět tisíc pět set')
    expect(numberToWordsCs(2000000)).toBe('dva miliony')
    expect(numberToWordsCs(2000000000)).toBe('dvě miliardy')
    expect(amountInWordsIn(1230.5, 'EUR', 'cs')).toBe('jeden tisíc dvě stě třicet EUR 50/100')
    expect(amountInWordsIn(-5, 'EUR', 'cs')).toBe('mínus pět EUR 00/100')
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
