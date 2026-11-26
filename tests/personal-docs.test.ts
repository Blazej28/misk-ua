import { describe, expect, it } from 'vitest'
import { capitalForReturn, filedReturn, incomesForReturn, kindFromFileName, normalizeForm, parsePersonalDoc, statementsForReturn, suggestForm } from '@/lib/personal/docs'
import { isSafeBlobPath, personalOwnerFromPath } from '@/lib/storage/private-blob'
import { computeAnnual } from '@/lib/pit/annual'

describe('parsePersonalDoc', () => {
  it('czyta PIT-11 z odpowiedzi modelu z tekstem wokół JSON', () => {
    const d = parsePersonalDoc(`Oto dane:\n{"kind":"pit-11","year":2025,"payer_name":"ACME Sp. z o.o.","payer_nip":"123-456-32-18",
      "incomes":[{"label":"Umowa o pracę","revenue":"85 000,50","costs":3000,"social":11653,"advance":5200},{"label":"x","revenue":0,"costs":0,"social":0,"advance":0}],
      "health":6600,"capital":null,"summary":"PIT-11 od ACME"}`)
    expect(d.kind).toBe('PIT-11')
    expect(d.year).toBe(2025)
    expect(d.payer_nip).toBe('1234563218')
    expect(d.incomes).toHaveLength(1)
    expect(d.incomes[0].revenue).toBe(85000.5)
    expect(d.capital).toBeNull()
  })

  it('zły JSON → domyślne wartości i podpowiedź rodzaju', () => {
    const d = parsePersonalDoc('nie wiem', 'UPO')
    expect(d.kind).toBe('UPO')
    expect(d.year).toBeNull()
    expect(d.incomes).toEqual([])
  })

  it('rozpoznaje rodzaj po nazwie pliku', () => {
    expect(kindFromFileName('PIT-11_2025_firma.pdf')).toBe('PIT-11')
    expect(kindFromFileName('pit11a zus.pdf')).toBe('PIT-11A')
    expect(kindFromFileName('UPO_PIT37.xml')).toBe('UPO')
    expect(kindFromFileName('PIT-37 2024.pdf')).toBe('ZEZNANIE')
    expect(kindFromFileName('skan.pdf')).toBeUndefined()
  })
})

describe('podstawianie do zeznania', () => {
  const docs = [
    { kind: 'PIT-11', year: 2025, payer_name: 'ACME', extracted: { incomes: [{ label: 'Umowa o pracę', revenue: 60000, costs: 3000, social: 8226, advance: 3000 }] } },
    { kind: 'PIT-11', year: 2024, payer_name: 'Stara', extracted: { incomes: [{ label: 'Umowa o pracę', revenue: 1, costs: 0, social: 0, advance: 0 }] } },
    { kind: 'PIT-8C', year: 2025, payer_name: 'Dom maklerski', extracted: { capital: { revenue: 10000, costs: 7000 } } },
  ]
  it('bierze PIT-11 tylko z danego roku', () => {
    const inc = incomesForReturn(docs, 2025)
    expect(inc).toHaveLength(1)
    expect(inc[0].payer).toBe('ACME · Umowa o pracę')
    const r = computeAnnual({ form: 'PIT-37', year: 2025, employment: inc })
    expect(r.taxDue).toBeGreaterThan(0)
  })
  it('sumuje PIT-8C', () => {
    expect(capitalForReturn(docs, 2025)).toEqual({ revenue: 10000, costs: 7000 })
  })
})

describe('pliki konta prywatnego', () => {
  it('ścieżka personal/<user>/<plik> jest dozwolona i wskazuje właściciela', () => {
    expect(isSafeBlobPath('personal/user-1/abc.pdf')).toBe(true)
    expect(personalOwnerFromPath('personal/user-1/abc.pdf')).toBe('user-1')
    expect(isSafeBlobPath('personal/../x/abc.pdf')).toBe(false)
    expect(personalOwnerFromPath('documents/c1/abc.pdf')).toBeNull()
  })
})

describe('rozpoznawanie formularza i podpowiedź', () => {
  it('normalizuje symbole PIT', () => {
    expect(normalizeForm('pit 28')).toBe('PIT-28')
    expect(normalizeForm('PIT-36L(19)')).toBe('PIT-36L')
    expect(normalizeForm(null)).toBeNull()
  })
  it('odczytuje korektę, datę złożenia i ryczałt', () => {
    const d = parsePersonalDoc('{"kind":"ZEZNANIE","year":2025,"form":"PIT-28","correction":true,"filed_at":"2026-03-12","to_pay":33179,"ryczalt":{"revenue":"120 000,00","advances":5000}}')
    expect(d.form).toBe('PIT-28')
    expect(d.correction).toBe(true)
    expect(d.filed_at).toBe('2026-03-12')
    expect(d.to_pay).toBe(33179)
    expect(d.ryczalt).toEqual({ revenue: 120000, advances: 5000 })
  })
  it('podpowiada tę samą formę co w zeszłym roku', () => {
    const s = suggestForm([{ kind: 'ZEZNANIE', year: 2025, extracted: { form: 'PIT-28' } }], 2026)
    expect(s.form).toBe('PIT-28')
  })
  it('bez zeznań: PIT-11 → PIT-37, sam PIT-8C → PIT-38, nic → wybór z listy', () => {
    expect(suggestForm([{ kind: 'PIT-11', year: 2025, extracted: {} }], 2025).form).toBe('PIT-37')
    expect(suggestForm([{ kind: 'PIT-8C', year: 2025, extracted: {} }], 2025).form).toBe('PIT-38')
    expect(suggestForm([], 2025).form).toBeNull()
  })
})

describe('dostęp księgowej', () => {
  it('sprawdza e-mail księgowej', async () => {
    const { isEmail } = await import('@/lib/personal/access')
    expect(isEmail('anna@biuro.pl')).toBe(true)
    expect(isEmail('anna@biuro')).toBe(false)
    expect(isEmail(' ')).toBe(false)
  })
})

describe('kwoty z wgranych zeznań', () => {
  it('odczytuje stawki ryczałtu i odliczenia', () => {
    const d = parsePersonalDoc('{"kind":"ZEZNANIE","form":"PIT-28","ryczalt":{"revenue":1639483.48,"advances":90419,"byRate":{"5,5%":1639483.48,"8.5":0},"social":12000,"health":3000}}')
    expect(d.ryczalt).toEqual({ revenue: 1639483.48, advances: 90419, byRate: { '5.5': 1639483.48 }, social: 12000, health: 3000 })
  })
  it('podpowiada kilka formularzy z tego samego roku', () => {
    const s = suggestForm([
      { kind: 'ZEZNANIE', year: 2024, extracted: { form: 'PIT-28' } },
      { kind: 'UPO', year: 2024, extracted: { form: 'PIT-38' } },
    ], 2025)
    expect(s.forms.sort()).toEqual(['PIT-28', 'PIT-38'])
  })
  it('bierze korektę przed pierwotnym zeznaniem', () => {
    const docs = [
      { kind: 'ZEZNANIE', year: 2025, extracted: { form: 'PIT-28', correction: false }, created_at: '2026-01-02' },
      { kind: 'ZEZNANIE', year: 2025, extracted: { form: 'PIT-28', correction: true }, created_at: '2026-01-01' },
    ]
    expect(filedReturn(docs, 2025, 'PIT-28')?.extracted.correction).toBe(true)
  })
})

describe('zestawienia od brokera i dywidendy', () => {
  it('odczytuje zestawienie i sumuje do PIT-38 (tylko PLN, dywidendy tylko z zagranicy)', () => {
    const a = parsePersonalDoc('{"kind":"ZESTAWIENIE","year":2025,"statement":{"institution":"Broker X","currency":"pln","foreign":true,"securities":{"revenue":10000,"costs":8000},"dividends":{"gross":1000,"taxPaid":150},"interest":{"gross":0,"taxPaid":0},"crypto":{"revenue":0,"costs":0}}}')
    const b = parsePersonalDoc('{"kind":"ZESTAWIENIE","year":2025,"statement":{"institution":"Bank PL","currency":"PLN","foreign":false,"securities":{"revenue":0,"costs":0},"interest":{"gross":500,"taxPaid":95}}}')
    const c = parsePersonalDoc('{"kind":"ZESTAWIENIE","year":2025,"statement":{"institution":"US Broker","currency":"USD","securities":{"revenue":5,"costs":1}}}')
    const sum = statementsForReturn([a, b, c].map(e => ({ kind: e.kind, year: e.year, extracted: e })), 2025)
    expect(sum.revenue).toBe(10000)
    expect(sum.costs).toBe(8000)
    expect(sum.dividends).toBe(1000)
    expect(sum.dividendsTaxPaid).toBe(150)
    expect(sum.otherCurrency).toEqual(['US Broker (USD)'])
  })
  it('PIT-38 liczy podatek od dywidend z zagranicy (część G)', () => {
    const r = computeAnnual({ form: 'PIT-38', year: 2025, capital: { revenue: 10000, costs: 8000, foreignTaxPaid: 0, cryptoRevenue: 0, cryptoCosts: 0, cryptoLossFromPrevYears: 0, dividends: 1000, dividendsTaxPaid: 150 } })
    // 2000 × 19% = 380 + (190 − 150) = 40
    expect(r.taxDue).toBe(420)
  })
})

describe('formatowanie kwot', () => {
  it('spacja co 3 cyfry', async () => {
    const { fmtAmount, fmtInput, unfmtInput } = await import('@/lib/personal/format')
    expect(fmtAmount(1902386.37)).toBe('1 902 386,37')
    expect(fmtAmount(9911)).toBe('9 911,00')
    expect(fmtInput('1902386,3')).toBe('1 902 386,3')
    expect(fmtInput('3456781')).toBe('3 456 781')
    expect(unfmtInput('3 456 781,5')).toBe('3456781,5')
  })
})

describe('KRS i odliczenia z zeznania', () => {
  it('odczytuje KRS (10 cyfr) i odliczenia', () => {
    const d = parsePersonalDoc('{"kind":"ZEZNANIE","form":"PIT-28","opp_krs":"KRS 270809","deductions":{"ikze":"9 388,80","donations":0}}')
    expect(d.opp_krs).toBe('0000270809')
    expect(d.deductions).toEqual({ ikze: 9388.8, donations: 0, internet: 0, rehabilitation: 0, thermo: 0 })
    expect(d.extract_v).toBeGreaterThanOrEqual(2)
  })
})
