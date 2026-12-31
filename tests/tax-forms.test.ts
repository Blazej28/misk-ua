import { describe, expect, it } from 'vitest'
import {
  guessLegalForm,
  legalFormFromGus,
  normalizeTaxForm,
  parseTaxFields,
  recordsFor,
  taxFormsFor,
} from '@/lib/tax-forms'

describe('formy opodatkowania', () => {
  it('JDG ma skalę, liniowy, ryczałt i kartę, bez CIT', () => {
    expect(taxFormsFor('jdg')).toEqual(['skala', 'liniowy', 'ryczalt', 'karta_podatkowa'])
  })
  it('spółki kapitałowe i komandytowe tylko CIT', () => {
    for (const f of [
      'spolka_zoo',
      'spolka_akcyjna',
      'prosta_spolka_akcyjna',
      'spolka_komandytowa',
      'spolka_komandytowo_akcyjna',
    ] as const) {
      expect(taxFormsFor(f)).toEqual(['cit_19', 'cit_9', 'estonski_cit'])
    }
  })
  it('spółka jawna: wspólnicy (PIT) albo CIT', () => {
    expect(taxFormsFor('spolka_jawna')).toContain('liniowy')
    expect(taxFormsFor('spolka_jawna')).toContain('estonski_cit')
  })
  it('bez formy prawnej pokazuje wszystkie formy', () => {
    expect(taxFormsFor(null)).toHaveLength(7)
  })
  it('ewidencja wynika z formy', () => {
    expect(recordsFor('jdg', 'ryczalt')).toEqual(['ewidencja_przychodow'])
    expect(recordsFor('spolka_zoo', 'cit_9')).toEqual(['pelna_ksiegowosc'])
    expect(recordsFor('jdg', 'liniowy')[0]).toBe('kpir')
  })
  it('stare wartości z bazy', () => {
    expect(normalizeTaxForm('vat')).toBe('not_set')
    expect(normalizeTaxForm('kpir')).toBe('not_set')
    expect(normalizeTaxForm('ryczalt')).toBe('ryczalt')
    expect(normalizeTaxForm(undefined)).toBe('not_set')
  })
  it('rozpoznaje formę prawną z nazwy', () => {
    expect(guessLegalForm('Tech Giants Sp. z o.o.')).toBe('spolka_zoo')
    expect(guessLegalForm('V TASK SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe('spolka_zoo')
    expect(guessLegalForm('The Goldfish S.A.')).toBe('spolka_akcyjna')
    expect(guessLegalForm('Kowalski i Nowak s.c.')).toBe('spolka_cywilna')
    expect(guessLegalForm('Abc Sp. j.')).toBe('spolka_jawna')
    expect(guessLegalForm('Xyz Sp. k.')).toBe('spolka_komandytowa')
    expect(guessLegalForm('DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI')).toBeNull()
    expect(legalFormFromGus('OSOBA FIZYCZNA PROWADZĄCA DZIAŁALNOŚĆ')).toBe('jdg')
  })
})

describe('parseTaxFields', () => {
  it('przyjmuje єдиний податок 5%, a polską stawkę 8,5% odrzuca', () => {
    const r = parseTaxFields({
      legalForm: 'jdg',
      taxForm: 'ryczalt',
      ryczaltRate: 5,
      accountingRecords: 'ewidencja_przychodow',
    })
    expect(r.error).toBeUndefined()
    expect(r.fields).toEqual({
      legal_form: 'jdg',
      tax_form: 'ryczalt',
      ryczalt_rate: 5,
      accounting_records: 'ewidencja_przychodow',
    })
    expect(parseTaxFields({ legalForm: 'jdg', taxForm: 'ryczalt', ryczaltRate: 8.5 }).error).toBeTruthy()
  })
  it('odrzuca CIT dla JDG i nieznane wartości', () => {
    expect(parseTaxFields({ legalForm: 'jdg', taxForm: 'cit_19' }).error).toBeTruthy()
    expect(parseTaxFields({ taxForm: 'cokolwiek' }).error).toBeTruthy()
    expect(parseTaxFields({ legalForm: 'x' }).error).toBeTruthy()
    expect(parseTaxFields({ taxForm: 'ryczalt', ryczaltRate: 7 }).error).toBeTruthy()
  })
  it('stara wartość kpir trafia do ewidencji, stawka ryczałtu czyszczona poza ryczałtem', () => {
    expect(parseTaxFields({ taxForm: 'kpir' }).fields).toEqual({
      tax_form: 'not_set',
      ryczalt_rate: null,
      accounting_records: 'kpir',
    })
    expect(parseTaxFields({ taxForm: 'liniowy', ryczaltRate: 8.5 }).fields.ryczalt_rate).toBeNull()
  })
  it('pomija pola, których nie podano', () => {
    expect(parseTaxFields({}).fields).toEqual({})
  })
})
