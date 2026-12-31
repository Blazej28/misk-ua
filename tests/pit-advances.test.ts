import { describe, expect, it } from 'vitest'
import { computePitAdvances, ownerHealth, scaleTax } from '@/lib/pit/advances'
import { pitParams } from '@/lib/pit/params'
import { purchaseCost, addressFromFa } from '@/lib/kpir/book'

const p = pitParams(2026)
const flat = (revenue: number, costs: number, social = 0, health = 0) =>
  Array.from({ length: 12 }, (_, i) => ({ month: i + 1, revenue, costs, social, health }))

describe('skala podatkowa', () => {
  it('liczy 12% minus kwota zmniejszająca i 32% nad progiem', () => {
    expect(scaleTax(30_000, p)).toBe(0)
    expect(scaleTax(100_000, p)).toBe(8400)
    expect(scaleTax(150_000, p)).toBe(14_400 - 3600 + 9600)
  })
  it('zaliczki narastające sumują się do podatku rocznego', () => {
    const res = computePitAdvances(
      2026,
      flat(20_000, 5_000, 1_000, 0),
      { form: 'skala', period: 'monthly', share: 1, lossDeduction: 0, deductSocial: true },
      p,
    )
    const sum = res.reduce((a, r) => a + r.advance, 0)
    // dochód 168 000, podstawa 168 000
    expect(res[11].baseCum).toBe(168_000)
    expect(sum).toBe(scaleTax(168_000, p))
    expect(res[0].advance).toBe(1800 - 3600 < 0 ? 0 : 1800 - 3600)
  })
})

describe('liniowy', () => {
  it('odlicza zdrowotną do limitu', () => {
    const res = computePitAdvances(
      2026,
      flat(30_000, 10_000, 1_500, 2_000),
      { form: 'liniowy', period: 'monthly', share: 1, lossDeduction: 0, deductSocial: true },
      p,
    )
    const last = res[11]
    expect(last.healthDeductCum).toBe(p.linearHealthLimit)
    expect(last.baseCum).toBe(240_000 - 18_000 - p.linearHealthLimit)
    expect(res.reduce((a, r) => a + r.advance, 0)).toBe(Math.round(last.baseCum * 0.19))
  })
  it('kwartalnie: 4 okresy', () => {
    const res = computePitAdvances(
      2026,
      flat(10_000, 0),
      { form: 'liniowy', period: 'quarterly', share: 0.5, lossDeduction: 0, deductSocial: true },
      p,
    )
    expect(res.map(r => r.month)).toEqual([3, 6, 9, 12])
    expect(res[0].advance).toBe(Math.round(15_000 * 0.19))
  })
})

describe('ryczałt', () => {
  it('stawki z ewidencji i 50% zdrowotnej', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      revenue: 10_000,
      costs: 0,
      revenueByRate: { '8.5': 10_000 },
      social: 0,
      health: 830.58,
    }))
    const res = computePitAdvances(
      2026,
      months,
      { form: 'ryczalt', period: 'monthly', share: 1, lossDeduction: 0, deductSocial: true },
      p,
    )
    expect(res[0].baseCum).toBe(Math.round(10_000 - 415.29))
    expect(res[0].advance).toBe(Math.round(res[0].baseCum * 0.085))
  })
  it('strata z lat ubiegłych obniża przychód i nie schodzi poniżej zera', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      revenue: 10_000,
      costs: 0,
      revenueByRate: { '8.5': 6_000, '3': 4_000 },
      social: 0,
      health: 0,
    }))
    const res = computePitAdvances(
      2026,
      months,
      { form: 'ryczalt', period: 'monthly', share: 1, lossDeduction: 15_000, deductSocial: true },
      p,
    )
    expect(res[0].lossUsed).toBe(10_000)
    expect(res[0].advance).toBe(0)
    expect(res[1].lossUsed).toBe(15_000)
    // Zostaje 5000 zł: 60% wg 8,5% i 40% wg 3%
    expect(res[1].advance).toBe(Math.round(3_000 * 0.085 + 2_000 * 0.03))
  })
})

describe('składka zdrowotna', () => {
  it('minimum i 9% dochodu', () => {
    expect(ownerHealth('skala', 1000, 0, 0, p)).toBe(p.healthMin)
    expect(ownerHealth('skala', 20_000, 2_000, 0, p)).toBe(1620)
    expect(ownerHealth('liniowy', 20_000, 0, 0, p)).toBe(980)
    expect(ownerHealth('ryczalt', 0, 0, 70_000, p)).toBe(p.healthRyczalt!.upTo300k)
  })
})

describe('KPiR', () => {
  it('koszt samochodu mieszanego: 75% z netto i połowy VAT', () => {
    expect(purchaseCost(1000, 230, 'car_mixed', true).amount).toBe(836.25)
    expect(purchaseCost(1000, 230, 'other_expenses', false).amount).toBe(1230)
  })
  it('adres z XML faktury', () => {
    const xml =
      '<Faktura><Podmiot1><Adres><KodKraju>PL</KodKraju><AdresL1>ul. Prosta 1</AdresL1><AdresL2>00-001 Warszawa</AdresL2></Adres></Podmiot1></Faktura>'
    expect(addressFromFa(xml, 'Podmiot1')).toBe('ul. Prosta 1, 00-001 Warszawa')
  })
})
