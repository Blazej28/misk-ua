import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import {
  costDay,
  deductionShare,
  monthlyAdvances,
  receiptDay,
  revenueDay,
  vatDeductDay,
  vatOutputDay,
} from '@/lib/closing/tax-dates'
import { incomeTaxRule } from '@/lib/closing/tax'
import { pitParams } from '@/lib/pit/params'

describe('daty VAT i podatku dochodowego wg przepisów', () => {
  it('VAT należny wg daty sprzedaży, a przy ustawieniu „data wystawienia” wg wystawienia', () => {
    const inv = { sale_date: '2026-11-28', issue_date: '2026-12-03' }
    expect(vatOutputDay(inv)).toBe('2026-11-28')
    expect(vatOutputDay(inv, 'issue')).toBe('2026-12-03')
    expect(vatOutputDay({ issue_date: '2026-12-03' })).toBe('2026-12-03')
  })

  it('przychód: wcześniejsza z dat sprzedaży i wystawienia', () => {
    expect(revenueDay({ sale_date: '2026-11-28', issue_date: '2026-12-03' })).toBe('2026-11-28')
    // faktura wystawiona przed wydaniem towaru – przychód w dniu wystawienia
    expect(revenueDay({ sale_date: '2027-01-05', issue_date: '2026-12-20' })).toBe('2026-12-20')
  })

  it('VAT naliczony: miesiąc otrzymania z KSeF, nie wcześniej niż sprzedaż; zaksięgowana – data księgowania', () => {
    const p = {
      origin: 'ksef',
      issue_date: '2026-11-30',
      sale_date: '2026-11-30',
      acquisition_date: '2026-12-01T08:00:00Z',
    }
    expect(receiptDay(p)).toBe('2026-12-01')
    expect(vatDeductDay(p)).toBe('2026-12-01')
    expect(vatDeductDay({ ...p, sale_date: '2026-12-15' })).toBe('2026-12-15')
    expect(vatDeductDay({ ...p, booking_type: 'cost', booking_date: '2027-01-10' })).toBe('2027-01-10')
    expect(vatDeductDay({ origin: 'photo', issue_date: '2026-10-02', created_at: '2026-11-04T10:00:00Z' })).toBe(
      '2026-11-04',
    )
  })

  it('koszt: data księgowania, przed zaksięgowaniem data wystawienia', () => {
    expect(costDay({ issue_date: '2026-11-30', acquisition_date: '2026-12-01' })).toBe('2026-11-30')
    expect(costDay({ issue_date: '2026-11-30', booking_type: 'cost', booking_date: '2026-12-01' })).toBe('2026-12-01')
  })

  it('część VAT do odliczenia', () => {
    expect(deductionShare('0')).toBe(0)
    expect(deductionShare('50')).toBe(0.5)
    expect(deductionShare(null)).toBe(1)
  })

  it.skipIf(IS_UA)('zaliczka CIT narastająco: strata z poprzedniego miesiąca zmniejsza zaliczkę', () => {
    const rows = monthlyAdvances(incomeTaxRule('cit_19'), [
      { revenue: 10_000, costs: 4_000 },
      { revenue: 1_000, costs: 5_000 },
      { revenue: 10_000, costs: 2_000 },
    ])
    expect(rows.map(r => r.advance)).toEqual([1140, 0, 760])
    expect(rows[2].ytdIncome).toBe(10_000)
    expect(rows[2].paidBefore).toBe(1140)
  })

  it.skipIf(IS_UA)('skala: kwota zmniejszająca i próg 32%', () => {
    const rule = incomeTaxRule('skala')
    const rows = monthlyAdvances(
      rule,
      [
        { revenue: 20_000, costs: 0 },
        { revenue: 110_000, costs: 0 },
      ],
      pitParams(2026),
    )
    expect(rows[0].advance).toBe(0)
    // 130 000: 120 000 × 12% − 3600 + 10 000 × 32% = 14 000
    expect(rows[1].ytdTax).toBe(14_000)
    expect(rows[1].advance).toBe(14_000)
  })

  it.skipIf(IS_UA)('ryczałt: od przychodu każdego miesiąca', () => {
    const rows = monthlyAdvances(incomeTaxRule('ryczalt', 12), [
      { revenue: 10_000, costs: 9_000 },
      { revenue: 5_000, costs: 0 },
    ])
    expect(rows.map(r => r.advance)).toEqual([1200, 600])
  })
})

describe('forma opodatkowania nieustawiona', () => {
  it.skipIf(IS_UA)('nie zakłada 19%, tylko prosi o ustawienie formy', () => {
    for (const f of [null, undefined, 'not_set', 'vat']) {
      const r = incomeTaxRule(f)
      expect(r.missing).toBe(true)
      expect(r.rate).toBe(0)
      expect(r.base).toBe('none')
      expect(r.note).toMatch(/Ustaw/)
    }
    expect(incomeTaxRule('cit_19').missing).toBeUndefined()
  })
})
