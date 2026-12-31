import { describe, expect, it } from 'vitest'
import { KEDU_XSD, xsdErrors } from './helpers/xsd'
import {
  buildDraEmployer,
  buildDraSelf,
  buildKedu,
  buildRca,
  CIVIL_TITLE,
  defaultTitleCode,
  draTotals,
  EMPLOYEE_TITLE,
  employerTotals,
  fpExemptByAge,
  ownerHealthDetails,
  ownerKeduNotes,
  validateDraInput,
  validateEmployerInput,
  workerContributions,
  type DraEmployerInput,
  type DraSelfInput,
} from '@/lib/zus/kedu'
import { socialZus } from '@/lib/settlement/zus'
import { pitParams, pitParamsForMonth } from '@/lib/pit/params'

// Przykład z poradnika ZUS DRA (maj 2026, skala, pełny ZUS z chorobowym, podstawa 5652 zł, zdrowotna 900 zł)
const z = socialZus({ variant: 'duzy', sickness: true })
const example: DraSelfInput = {
  month: '2026-05',
  dueDay: 20,
  payer: {
    nip: '123-456-32-18',
    shortName: 'Firma Jan Kowalski',
    lastName: 'Kowalski',
    firstName: 'Jan',
    pesel: '80010112345',
    birthDate: '1980-01-01',
  },
  titleCode: '0510',
  socialBase: z.base,
  accidentRatePct: 1.67,
  emerytalna: z.emerytalna,
  rentowa: z.rentowa,
  chorobowa: z.chorobowa,
  wypadkowa: z.wypadkowa,
  fp: z.fp,
  health: { form: 'skala', income: 10000, base: 10000, amount: 900 },
  filledOn: '2026-06-05',
}

describe('KEDU: DRA osoby płacącej za siebie', () => {
  it('kwoty jak w przykładzie z poradnika ZUS', () => {
    expect(z).toMatchObject({
      base: 5652,
      emerytalna: 1103.27,
      rentowa: 452.16,
      chorobowa: 138.47,
      wypadkowa: 94.39,
      fp: 138.47,
    })
    expect(draTotals(example)).toEqual({ social: 1788.29, health: 900, fp: 138.47, toPay: 2826.76 })
  })

  it('pola bloków jak we wzorze DRA', () => {
    const x = buildDraSelf(example)
    expect(x).toContain('<I><p1>6</p1><p2><p1>01</p1><p2>2026-05</p2></p2></I>')
    expect(x).toContain(
      '<II><p1>1234563218</p1><p3>80010112345</p3><p6>Firma Jan Kowalski</p6><p7>Kowalski</p7><p8>Jan</p8><p9>1980-01-01</p9></II>',
    )
    expect(x).toContain('<III><p1>1</p1><p3>1.67</p3></III>')
    expect(x).toContain('<p4>1103.27</p4><p5>452.16</p5><p6>1555.43</p6>')
    expect(x).toContain('<p22>138.47</p22><p23>94.39</p23><p24>232.86</p24><p37>1788.29</p37>')
    expect(x).toContain('<VI><p2>900.00</p2><p5>900.00</p5><p7>900.00</p7></VI>')
    expect(x).toContain('<VII><p1>138.47</p1><p3>138.47</p3></VII>')
    expect(x).toContain('<IX><p2>2826.76</p2></IX>')
    expect(x).toContain(
      '<X><p1><p1>0510</p1><p2>0</p2><p3>0</p3></p1><p2>5652.00</p2><p3>5652.00</p3><p4>5652.00</p4><p5>10000.00</p5></X>',
    )
    expect(x).toContain('<XI><p1>1</p1><p2>10000.00</p2><p3>10000.00</p3><p4>900.00</p4></XI>')
    expect(x).not.toMatch(/<(\w+)><\/\1>/)
  })

  it('plik zgodny ze schematem kedu_5_7.xsd', () => {
    const variants: DraSelfInput[] = [
      example,
      {
        ...example,
        dueDay: 15,
        titleCode: '0570',
        ...socialZus({ variant: 'preferencyjny', sickness: false }),
        socialBase: 1441.8,
        payer: { nip: '1234563218', shortName: 'A&B <test>' },
      },
      {
        ...example,
        titleCode: '0540',
        socialBase: 0,
        emerytalna: 0,
        rentowa: 0,
        chorobowa: 0,
        wypadkowa: 0,
        fp: 0,
        health: { form: 'ryczalt', income: 120000, base: 9228.67, amount: 830.58 },
      },
      { ...example, health: { form: 'liniowy', income: 0, base: 4806, amount: 432.54 } },
    ]
    const xml = buildKedu(variants.map((v, i) => buildDraSelf(v, i + 1)))
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('A&amp;B &lt;test&gt;')
    const r = xsdErrors(xml, KEDU_XSD)
    expect(r).toBeNull()
  })

  it('zdrowotna właściciela wg formy (2026)', () => {
    const p = pitParams(2026)
    expect(ownerHealthDetails('skala', 10000, 0, p)).toEqual({ income: 10000, base: 10000, amount: 900 })
    // od 1.02.2026 minimum: podstawa 100% minimalnego (4806 zł), 9% = 432,54 zł
    expect(ownerHealthDetails('skala', 1000, 0, p)).toEqual({ income: 1000, base: 4806, amount: 432.54 })
    // styczeń 2026 – rok składkowy 2.2025–1.2026: 75% × 4666 = 3499,50 zł, 9% = 314,955 → 314,96 zł
    expect(ownerHealthDetails('skala', 1000, 0, pitParamsForMonth(2026, 1))).toEqual({
      income: 1000,
      base: 3499.5,
      amount: 314.96,
    })
    expect(ownerHealthDetails('liniowy', 20000, 0, p)).toEqual({ income: 20000, base: 20000, amount: 980 })
    expect(ownerHealthDetails('ryczalt', 0, 120000, p)).toEqual({ income: 120000, base: 9228.67, amount: 830.58 })
  })

  it('kod tytułu i walidacja danych', () => {
    expect(defaultTitleCode('duzy', null)).toBe('0510')
    expect(defaultTitleCode('preferencyjny', null)).toBe('0570')
    expect(defaultTitleCode('preferencyjny', 2500)).toBe('0590')
    expect(defaultTitleCode('ulga_na_start', null)).toBe('0540')
    expect(validateDraInput(example)).toEqual([])
    expect(validateDraInput({ ...example, payer: { nip: '12', shortName: '' } })).toEqual([
      'Firma nie ma poprawnego NIP (10 cyfr)',
      'Brak nazwy firmy',
    ])
  })
})

describe('KEDU: DRA i RCA pracodawcy', () => {
  const zl = workerContributions({ kind: 'civil', base: 5000, sickness: false, accidentRatePct: 1.67, minWage: 4806 })
  const pr = workerContributions({
    kind: 'employee',
    base: 4000,
    sickness: false,
    accidentRatePct: 1.67,
    minWage: 4806,
  })
  const owner = socialZus({ variant: 'duzy', sickness: false })
  const input: DraEmployerInput = {
    month: '2026-12',
    dueDay: 20,
    payer: {
      nip: '1234563218',
      regon: '123456785',
      shortName: 'Firma Jan Kowalski',
      lastName: 'Kowalski',
      firstName: 'Jan',
      pesel: '80010112345',
      birthDate: '1980-01-01',
    },
    accidentRatePct: 1.67,
    persons: [
      {
        lastName: 'Kowalski',
        firstName: 'Jan',
        pesel: '80010112345',
        titleCode: '0510',
        pensionBase: owner.base,
        sicknessBase: 0,
        accidentBase: owner.base,
        ub: { emerytalna: owner.emerytalna, rentowa: owner.rentowa, chorobowa: 0, wypadkowa: owner.wypadkowa },
        pl: { emerytalna: 0, rentowa: 0, wypadkowa: 0 },
        healthBase: 10000,
        health: 900,
        zdr: { form: 'skala', income: 10000, base: 10000, amount: 900 },
        fp: owner.fp,
        fgsp: 0,
      },
      { lastName: 'Nowak', firstName: 'Anna', pesel: '92071312340', titleCode: CIVIL_TITLE, ...zl },
      {
        lastName: 'Wiśniewska',
        firstName: 'Ewa',
        pesel: '95020212348',
        titleCode: EMPLOYEE_TITLE,
        workTime: { num: 1, den: 1 },
        ...pr,
        ppkPayer: 60,
      },
    ],
    filledOn: '2027-01-05',
  }

  it('składki zleceniobiorcy jak na rachunku (9,76% + 1,5%) i części płatnika', () => {
    expect(zl).toMatchObject({
      ub: { emerytalna: 488, rentowa: 75, chorobowa: 0, wypadkowa: 0 },
      pl: { emerytalna: 488, rentowa: 325, wypadkowa: 83.5 },
      healthBase: 4437,
      health: 399.33,
      fp: 122.5,
      fgsp: 5,
    })
  })

  it('pracownik: chorobowa obowiązkowa, bez FP poniżej minimalnego wynagrodzenia', () => {
    expect(pr.ub.chorobowa).toBe(98)
    expect(pr.sicknessBase).toBe(4000)
    expect(pr.fp).toBe(0)
    expect(pr.fgsp).toBe(4)
  })

  it('bez FP i FGŚP od miesiąca po 55. (kobieta) / 60. (mężczyzna) urodzinach', () => {
    expect(fpExemptByAge('66010112355', '2026-02')).toBe(true) // mężczyzna, 60 lat w 01.2026
    expect(fpExemptByAge('66010112355', '2026-01')).toBe(false)
    expect(fpExemptByAge('71050512348', '2026-06')).toBe(true) // kobieta, 55 lat w 05.2026
    expect(fpExemptByAge('92071312340', '2026-12')).toBe(false)
  })

  it('DRA: sumy z RCA w polach płatnika i ubezpieczonych', () => {
    const t = employerTotals(input)
    expect(t.persons).toBe(3)
    const x = buildDraEmployer(input)
    expect(x).toContain('<III><p1>3</p1><p3>1.67</p3></III>')
    // emerytalna: właściciel + zleceniobiorca + pracownik (ubezpieczeni), zleceniobiorca + pracownik (płatnik)
    expect(x).toContain(`<p4>${(owner.emerytalna + 488 + 390.4).toFixed(2)}</p4>`)
    expect(x).toContain(`<p7>${(488 + 390.4).toFixed(2)}</p7>`)
    expect(x).toContain(`<p26>${(83.5 + 66.8).toFixed(2)}</p26>`)
    expect(x).toContain(`<VII><p1>${(owner.fp + 122.5).toFixed(2)}</p1><p2>9.00</p2>`)
    expect(x).not.toContain('<X>')
    expect(x).not.toContain('<XI>')
    expect(x).toContain(`<IX><p2>${t.toPay.toFixed(2)}</p2></IX>`)
    expect(t.toPay).toBeCloseTo(t.social + t.health + t.fp + t.fgsp, 2)
  })

  it('RCA: blok III dla każdej osoby, właściciel z częścią E', () => {
    const x = buildRca(input)
    expect(x).toContain('<III id_bloku="1"><A><p1>Kowalski</p1><p2>Jan</p2><p3>P</p3><p4>80010112345</p4></A>')
    expect(x).toContain('<E><p1>1</p1><p2>10000.00</p2><p3>10000.00</p3><p4>900.00</p4></E>')
    expect(x).toContain('<III id_bloku="2"><A><p1>Nowak</p1>')
    expect(x).toContain(
      '<p1><p1>0411</p1><p2>0</p2><p3>0</p3></p1><p4>5000.00</p4><p6>5000.00</p6><p7>488.00</p7><p8>75.00</p8><p11>488.00</p11><p12>325.00</p12><p14>83.50</p14><p29>1459.50</p29>',
    )
    expect(x).toContain('<C><p1>4437.00</p1><p4>399.33</p4></C>')
    expect(x).toContain('<p3><p1>1</p1><p2>1</p2></p3>')
    expect(x).toContain('<p28>60.00</p28>')
  })

  it('walidacja: brak PESEL i brak osób', () => {
    expect(validateEmployerInput({ ...input, persons: [] }).join(' ')).toContain('nie ma nikogo')
    expect(validateEmployerInput({ ...input, persons: [{ ...input.persons[1], pesel: '' }] }).join(' ')).toContain(
      'Brak PESEL: Anna Nowak',
    )
    expect(validateEmployerInput(input)).toEqual([])
  })

  it('plik z DRA i RCA zgodny ze schematem KEDU 5.7', () => {
    const r = xsdErrors(buildKedu([buildDraEmployer(input, 1), buildRca(input, 2)]), KEDU_XSD)
    expect(r).toBeNull()
  })
})

describe('uwagi do pliku: czego nie zawiera, a co właściciel wykazuje w ePłatniku', () => {
  it('wakacje składkowe: kod wg tytułu, przy uldze na start bez uwagi', () => {
    expect(ownerKeduNotes('2026-12', '0510', false)).toEqual([expect.stringContaining('z kodem 05 14')])
    expect(ownerKeduNotes('2026-12', '0570', false)[0]).toContain('z kodem 05 74')
    expect(ownerKeduNotes('2026-12', '0590', true)[0]).toContain('z kodem 05 94')
    expect(ownerKeduNotes('2026-12', '0540', false)).toEqual([])
  })

  it('roczne rozliczenie zdrowotnej tylko w dokumentach za kwiecień: DRA XII albo RCA III.F', () => {
    expect(ownerKeduNotes('2027-04', '0540', false)).toEqual([expect.stringContaining('blok XII w DRA')])
    expect(ownerKeduNotes('2027-04', '0510', true)[1]).toContain('blok III.F w raporcie RCA')
  })
})

it('pliki mają przestrzeń nazw aktualnego wzoru ZUS', () => {
  expect(buildKedu([buildDraSelf(example)])).toContain(
    '<KEDU xmlns="http://www.zus.pl/2026/KEDU_5_7" wersja_schematu="1">',
  )
})
