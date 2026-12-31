import { describe, expect, it } from 'vitest'
import {
  accountingScope,
  autoAccountingScope,
  cleanScopeOn,
  normalizePkd,
  ryczaltRateHint,
  scopeForPath,
  companyFormSummary,
} from '@/lib/tax-forms'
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
  it('spółka jawna z pełną księgowością na liniowym: bilans i podatek od zysku', () => {
    const s = accountingScope({
      legal_form: 'spolka_jawna',
      tax_form: 'liniowy',
      accounting_records: 'pelna_ksiegowosc',
    })
    expect(s).toMatchObject({ pelna: true, cit: true, kpir: false })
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
    expect(companyFormSummary({ legal_form: 'jdg', tax_form: 'ryczalt', ryczalt_rate: 5.5 })).toBe('JDG · ryczałt 5,5%')
  })
})

describe('PKD i stawka ryczałtu', () => {
  it('normalizuje kod', () => {
    expect(normalizePkd('4333Z')).toBe('43.33')
    expect(normalizePkd('43.39.z')).toBe('43.39')
    expect(normalizePkd('abc')).toBeNull()
  })
  it('budowlanka 5,5%', () => {
    expect(ryczaltRateHint('43.33.Z')?.rate).toBe(5.5)
  })
  it('najem od podmiotu powiązanego: dopisek dopiero od 2027 r., stawka domyślna bez zmian', () => {
    const h26 = ryczaltRateHint('68.20.Z', 2026)
    const h27 = ryczaltRateHint('68.20.Z', 2027)
    expect(h26?.rate).toBe(8.5)
    expect(h26?.reason).not.toContain('powiązan')
    expect(h27?.rate).toBe(8.5)
    expect(h27?.reason).toContain('od podmiotu powiązanego – 15%')
    expect(h27?.reason).toContain('własności intelektualnej podmiotowi powiązanemu – 17%')
  })
  it('pozostałe usługi 8,5% bez progu i bez dopisku o podmiocie powiązanym', () => {
    expect(ryczaltRateHint('96.09.Z', 2027)?.reason).toBe('pozostałe usługi (8,5%)')
    expect(ryczaltRateHint('43.33.Z', 2027)?.reason).not.toContain('powiązan')
  })
})

describe('porównanie form opodatkowania', () => {
  const base = {
    year: 2026,
    revenue: 400_000,
    costs: 100_000,
    social: 20_000,
    ryczaltRate: 5.5,
    ipBoxShare: 0,
    eurRate: 4.25,
  }
  it('JDG: skala, liniowy i ryczałt; przy niskich kosztach wygrywa ryczałt 5,5%', () => {
    const r = compareTaxForms({ ...base, legalForm: 'jdg' })
    expect(r.options.map(o => o.key)).toEqual(['skala', 'liniowy', 'ryczalt'])
    expect(r.best).toBe('ryczalt')
  })
  it('najem i zakwaterowanie: 8,5% do 100 000 zł, a od nadwyżki 12,5%', () => {
    const rent = { ...base, revenue: 300_000, social: 0, ryczaltRate: 8.5, legalForm: 'jdg' as const }
    const tax = (i: Parameters<typeof compareTaxForms>[0]) =>
      compareTaxForms(i).options.find(o => o.key === 'ryczalt')!.incomeTax
    // 100 000 × 8,5% + 200 000 × 12,5% = 33 500 zł od całego przychodu, czyli średnio 11,1667%
    expect(tax({ ...rent, ryczaltOver100k: 12.5 }) / tax(rent)).toBeCloseTo(33_500 / 25_500, 3)
    expect(tax({ ...rent, revenue: 100_000, ryczaltOver100k: 12.5 })).toBe(tax({ ...rent, revenue: 100_000 }))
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

describe('podpowiedź stawki ryczałtu według art. 12 ustawy (PKD 2007 i PKD 2025)', () => {
  const rate = (pkd: string) => ryczaltRateHint(pkd, 2027)?.rate ?? null
  it.each([
    // naprawa pojazdów to usługa, handel autami i częściami to handel
    [8.5, ['45.20.Z', '95.31.A', '95.32.Z', '33.12.Z']],
    [3, ['45.11.Z', '47.81.Z', '47.82.Z', '46.72.Z', '47.11.Z', '56.11.Z', '56.10.A']],
    [15, ['46.19.Z', '63.10.D', '66.22.Z', '68.31.Z', '69.20.A', '70.20.Z', '73.11.Z', '74.20.Z', '74.30.Z']],
    [15, ['78.20.Z', '79.12.Z', '80.10.Z', '82.20.Z', '90.01.Z', '93.13.Z']],
    [14, ['71.11.Z', '71.12.B', '74.10.Z', '74.12.Z', '86.23.Z']],
    [8.5, ['88.91.Z', '87.10.Z', '74.99.Z']],
    [12, ['62.01.Z', '62.10.B', '62.20.B', '58.29.Z']],
    [10, ['68.10.Z', '68.11.Z']],
    [8.5, ['55.10.Z', '55.20.Z', '68.20.Z', '77.11.Z', '77.32.Z', '49.32.Z', '49.33.Z', '53.20.Z', '52.29.C']],
    [8.5, ['81.21.Z', '85.59.A', '96.21.Z', '96.22.Z', '96.02.Z']],
    [5.5, ['43.33.Z', '49.41.Z', '10.71.Z', '25.11.Z']],
    // pośrednictwo w usługach: w PKWiU dział 79 i grupa 82.9, a nie usługa, której dotyczy
    [15, ['43.60.Z', '55.40.Z', '56.40.Z', '77.51.Z', '82.40.Z', '95.40.Z', '96.40.Z']],
    [3, ['47.91.Z']],
    [null, ['68.12.A', '47.92.Z']],
  ] as [number | null, string[]][])('%s%%', (r, codes) => {
    for (const c of codes) expect([c, rate(c)]).toEqual([c, r])
  })
  it('zakwaterowanie i najem mają próg 100 000 zł w opisie', () => {
    for (const c of ['55.20.Z', '68.20.Z', '77.11.Z', '72.10.Z'])
      expect(ryczaltRateHint(c, 2026)?.reason).toContain('nadwyżka ponad 100 000 zł 12,5%')
  })
  it('wynajem sprzętu bez progu: 12,5% dotyczy tylko pojazdów i kontenerów', () => {
    expect(ryczaltRateHint('77.39.Z', 2026)?.over100k).toBeUndefined()
    expect(ryczaltRateHint('77.12.Z', 2026)?.over100k).toBe(12.5)
  })
})
