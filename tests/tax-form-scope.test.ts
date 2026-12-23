import { describe, expect, it } from 'vitest'
import { accountingScope, autoAccountingScope, cleanScopeOn, normalizePkd, ryczaltRateHint, scopeForPath, companyFormSummary } from '@/lib/tax-forms'
import { compareTaxForms } from '@/lib/tax-form-compare'

describe('zakres księgowości wg formy firmy', () => {
  it('JDG na ryczałcie: ewidencja przychodów, bez planu kont i CIT', () => {
    const s = accountingScope({ legal_form: 'jdg', tax_form: 'ryczalt', accounting_records: 'ewidencja_przychodow' })
    expect(s).toMatchObject({ known: true, kpir: true, ryczalt: true, pelna: false, cit: false, pit: true })
  })
  it('sp. z o.o. z CIT: pełna księgowość, bez KPiR i PIT', () => {
    const s = accountingScope({ legal_form: 'spolka_zoo', tax_form: 'cit_19', accounting_records: 'pelna_ksiegowosc' })
    expect(s).toMatchObject({ kpir: false, pelna: true, cit: true, pit: false })
  })
  it('sp. z o.o. bez ustawionej formy opodatkowania i tak jest podatnikiem CIT', () => {
    expect(accountingScope({ legal_form: 'spolka_zoo', tax_form: 'not_set' }).cit).toBe(true)
  })
  it('spółka jawna z pełną księgowością na liniowym: bilans tak, CIT nie', () => {
    const s = accountingScope({ legal_form: 'spolka_jawna', tax_form: 'liniowy', accounting_records: 'pelna_ksiegowosc' })
    expect(s).toMatchObject({ pelna: true, cit: false, pit: true, kpir: false })
  })
  it('nieznana forma: wszystko widoczne', () => {
    expect(accountingScope({}).known).toBe(false)
    expect(accountingScope(null).kpir && accountingScope(null).pelna).toBe(true)
  })
  it('strony księgowości', () => {
    expect(scopeForPath('/ksiegi')).toBe('kpir')
    expect(scopeForPath('/ksiegi/srodki-trwale')).toBeNull()
    expect(scopeForPath('/ksiegowosc')).toBe('pelna')
    expect(scopeForPath('/ksiegowosc/rozrachunki')).toBeNull()
    expect(scopeForPath('/ksiegowosc/sprawozdania')).toBe('pelna')
    expect(scopeForPath('/pit-roczne')).toBe('pit')
  })
  it('VAT: zwolniony z VAT nie widzi rejestrów VAT i JPK_V7, VAT-UE zostaje', () => {
    expect(accountingScope({ legal_form: 'jdg', tax_form: 'liniowy', vat_payer: false }).vat).toBe(false)
    expect(accountingScope({ legal_form: 'jdg', tax_form: 'liniowy' }).vat).toBe(true)
    expect(accountingScope({ vat_payer: false })).toMatchObject({ known: false, vat: false, kpir: true })
    expect(scopeForPath('/invoices/vat')).toBe('vat')
    expect(scopeForPath('/invoices/vat/informacje')).toBeNull()
  })
  it('checklisty JDG tylko dla firm na PIT', () => {
    expect(scopeForPath('/checklists')).toBe('pit')
    expect(accountingScope({ legal_form: 'spolka_zoo' }).pit).toBe(false)
  })
  it('opis formy', () => {
    expect(companyFormSummary({ legal_form: 'jdg', tax_form: 'ryczalt', ryczalt_rate: 5 })).toBe('ФОП · єдиний податок 5%')
  })
})

describe('PKD i stawka ryczałtu', () => {
  it('normalizuje kod', () => {
    expect(normalizePkd('4333Z')).toBe('43.33')
    expect(normalizePkd('43.39.z')).toBe('43.39')
    expect(normalizePkd('43.33')).toBe('43.33')
    expect(normalizePkd('abc')).toBeNull()
  })
  it('budowlanka 5,5%', () => {
    expect(ryczaltRateHint('43.33.Z')?.rate).toBe(5.5)
  })
})

describe('porównanie form opodatkowania', () => {
  const base = { year: 2026, revenue: 400_000, costs: 100_000, social: 20_000, ryczaltRate: 5.5, ipBoxShare: 0, eurRate: 4.25 }
  it('JDG: skala, liniowy i ryczałt; przy niskich kosztach wygrywa ryczałt 5,5%', () => {
    const r = compareTaxForms({ ...base, legalForm: 'jdg' })
    expect(r.options.map(o => o.key)).toEqual(['skala', 'liniowy', 'ryczalt'])
    expect(r.best).toBe('ryczalt')
  })
  it('sp. z o.o.: tylko formy CIT', () => {
    const r = compareTaxForms({ ...base, social: 0, legalForm: 'spolka_zoo' })
    expect(r.options.map(o => o.key)).toEqual(['cit_9', 'cit_19', 'estonski_cit'])
    expect(r.options.find(o => o.key === 'cit_9')?.incomeTax).toBe(27_000)
  })
})

describe('działy włączone ręcznie mimo formy firmy', () => {
  const jdg = { legal_form: 'jdg', tax_form: 'liniowy', accounting_records: 'kpir', vat_payer: false }
  it('bez ręcznych włączeń: dział niepasujący jest ukryty', () => {
    expect(accountingScope(jdg).pelna).toBe(false)
    expect(accountingScope(jdg, []).vat).toBe(false)
  })
  it('ręcznie włączony dział jest widoczny, reszta wg formy', () => {
    const s = accountingScope(jdg, ['pelna', 'vat'])
    expect(s.pelna && s.vat).toBe(true)
    expect(s.cit).toBe(false)
    expect(s.kpir).toBe(true)
    expect(autoAccountingScope(jdg).pelna).toBe(false)
  })
  it('nieznane klucze są pomijane', () => {
    expect(cleanScopeOn(['vat', 'x', 'vat', 3])).toEqual(['vat'])
    expect(cleanScopeOn(null)).toEqual([])
  })
})
