import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  detectUaTaxId,
  edrpouCheckDigit,
  fopLimitStatus,
  fopMonthlyTaxes,
  isValidEdrpou,
  isValidRnokpp,
  isValidVatIpn,
  rnokppBirthDate,
  rnokppCheckDigit,
  rnokppSex,
  uaVat,
} from '@/lib/country/ua'

describe('moduły tylko-PL w proxy', () => {
  it('matcher w proxy.ts wymienia każdą stronę z pl-only.ts i nic ponad to', () => {
    const src = readFileSync('proxy.ts', 'utf8')
    const matcher = [...src.slice(src.indexOf('matcher:')).matchAll(/'(\/[^']*)'/g)].map(m => m[1])
    expect(matcher.sort()).toEqual(
      [
        '/',
        '/program-polecajacy',
        '/api/:path*',
        ...PL_ONLY_EXACT_PATHS,
        ...PL_ONLY_PATHS.map(p => `${p}/:path*`),
      ].sort(),
    )
  })
  it('API tylko-PL zablokowane, lista zakupów działa', () => {
    for (const p of ['/api/ksef/sync', '/api/pit-roczne/x', '/api/hr/payroll', '/api/hr/vacations', '/api/whitelist'])
      expect(isPlOnlyApi(p)).toBe(true)
    for (const p of ['/api/ksef/invoices', '/api/hr/employees', '/api/hr/absences', '/api/kalendarz'])
      expect(isPlOnlyApi(p)).toBe(false)
  })
})

describe('ЄДРПОУ', () => {
  it('przyjmuje prawdziwe kody', () => {
    expect(isValidEdrpou('14360570')).toBe(true) // ПриватБанк
    expect(isValidEdrpou('21133352')).toBe(true) // Універсал Банк (monobank), druga runda wag
    expect(isValidEdrpou('14 360 570')).toBe(true)
  })
  it('odrzuca złą cyfrę kontrolną i format', () => {
    expect(isValidEdrpou('14360571')).toBe(false)
    expect(isValidEdrpou('1436057')).toBe(false)
    expect(isValidEdrpou('abcdefgh')).toBe(false)
  })
  it('liczy cyfrę kontrolną dla zakresu 30–60 mln', () => {
    const c = edrpouCheckDigit('4000000')
    expect(isValidEdrpou('4000000' + c)).toBe(true)
  })
})

describe('РНОКПП', () => {
  const first9 = '358920122' // 35892 dni od 31.12.1899 = 08.04.1998
  const valid = first9 + rnokppCheckDigit(first9)
  it('sprawdza cyfrę kontrolną', () => {
    expect(isValidRnokpp(valid)).toBe(true)
    const wrong = first9 + ((rnokppCheckDigit(first9) + 1) % 10)
    expect(isValidRnokpp(wrong)).toBe(false)
    expect(isValidRnokpp('123')).toBe(false)
  })
  it('odczytuje datę urodzenia i płeć', () => {
    expect(rnokppBirthDate(valid)).toBe('1998-04-08')
    expect(rnokppSex(valid)).toBe('F') // 9. cyfra 2 – parzysta
  })
})

describe('rozpoznawanie identyfikatora', () => {
  it('po długości', () => {
    expect(detectUaTaxId('14360570')).toEqual({ kind: 'edrpou', valid: true })
    expect(detectUaTaxId('1234567890')?.kind).toBe('rnokpp')
    expect(detectUaTaxId('123456789012')).toEqual({ kind: 'ipn', valid: true })
    expect(isValidVatIpn('12345678901')).toBe(false)
    expect(detectUaTaxId('12')).toBeNull()
  })
})

describe('ФОП i ПДВ', () => {
  it('limit grupy', () => {
    expect(fopLimitStatus(3, 5_000_000).state).toBe('ok')
    expect(fopLimitStatus(3, 8_500_000).state).toBe('near')
    expect(fopLimitStatus(1, 1_500_000).state).toBe('exceeded')
    expect(fopLimitStatus(4, 1).state).toBe('none')
  })
  it('podatki miesięczne', () => {
    expect(fopMonthlyTaxes(2)).toMatchObject({ singleTax: 1729.4, militaryLevy: 864.7 })
    expect(fopMonthlyTaxes(3, 100_000)).toMatchObject({ singleTax: 5000, militaryLevy: 1000 })
    expect(fopMonthlyTaxes(3, 100_000, true).singleTax).toBe(3000)
  })
  it('ПДВ od netto i brutto', () => {
    expect(uaVat(1000, 20)).toEqual({ net: 1000, vat: 200, gross: 1200 })
    expect(uaVat(1200, 20, 'gross')).toEqual({ net: 1000, vat: 200, gross: 1200 })
    expect(uaVat(107, 7, 'gross')).toEqual({ net: 100, vat: 7, gross: 107 })
  })
})

import { taxAuthorityFromText } from '@/lib/taxes/classify'
import { isPlOnlyApi, isPlOnlyPath, PL_ONLY_EXACT_PATHS, PL_ONLY_PATHS } from '@/lib/country/ua/pl-only'

describe('ekrany tylko-PL', () => {
  it('wyłącza KSeF, ZUS, JPK, PIT i podstrony', () => {
    expect(isPlOnlyPath('/ksef')).toBe(true)
    expect(isPlOnlyPath('/ksef/123')).toBe(false) // karta faktury zakupu zostaje
    expect(isPlOnlyPath('/hr/payroll/lista')).toBe(true)
    expect(isPlOnlyPath('/hr/urlopy')).toBe(true)
    expect(isPlOnlyPath('/companies/zus')).toBe(true)
    expect(isPlOnlyPath('/invoices/vat/informacje')).toBe(true)
    expect(isPlOnlyPath('/rozliczenie?sekcja=zus')).toBe(true)
  })
  it('zostawia wspólne ekrany', () => {
    expect(isPlOnlyPath('/invoices')).toBe(false)
    expect(isPlOnlyPath('/invoices?tab=sales')).toBe(false)
    expect(isPlOnlyPath('/rozliczenie')).toBe(false)
    expect(isPlOnlyPath('/ksefx')).toBe(false)
    expect(isPlOnlyPath('/companies')).toBe(false)
  })
})

describe('rozpoznawanie płatności podatków (UA)', () => {
  it('ЄСВ i podatki tak, zwykła faktura „у т.ч. ПДВ” nie', () => {
    expect(taxAuthorityFromText('Сплата ЄСВ за 4 квартал 2026')).toBe('zus')
    expect(taxAuthorityFromText('Єдиний податок 3 група', 'ГУК у Львівській обл.')).toBe('us')
    expect(taxAuthorityFromText('Військовий збір із зарплати')).toBe('us')
    expect(taxAuthorityFromText('Сплата ПДВ за листопад')).toBe('us')
    expect(taxAuthorityFromText('Оплата за рахунком 15, у т.ч. ПДВ 20% 2000,00')).toBeNull()
  })
})
