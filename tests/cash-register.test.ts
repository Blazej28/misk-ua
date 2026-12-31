import { describe, expect, it } from 'vitest'
import { completeLine, mergeBreakdown, prepareCashReport, sameReport, sumCashReports } from '@/lib/cash-register/core'

describe('sprzedaż z kasy: przeliczenia', () => {
  it('z brutto liczy VAT jak kasa (od brutto)', () => {
    expect(completeLine({ rate: '20', gross: 120 })).toEqual({ rate: '20', net: 100, vat: 20, gross: 120 })
    expect(completeLine({ rate: '7', gross: 1070 })).toEqual({ rate: '7', net: 1000, vat: 70, gross: 1070 })
    expect(completeLine({ rate: 'zw', gross: 50 })).toEqual({ rate: 'zw', net: 50, vat: 0, gross: 50 })
  })

  it('rozpoznaje literę А i procenty, łączy stawki', () => {
    const l = mergeBreakdown([
      { rate: 'А' as never, gross: 120 },
      { rate: '20%' as never, gross: 240 },
      { rate: '14', gross: 114 },
    ])
    expect(l).toEqual([
      { rate: '20', net: 300, vat: 60, gross: 360 },
      { rate: '14', net: 100, vat: 14, gross: 114 },
    ])
  })

  it('raport miesięczny: miesiąc rozliczenia i sumy', () => {
    const r = prepareCashReport({
      report_type: 'monthly',
      date_from: '2026-10-01',
      date_to: '2026-10-31',
      receipts_count: 412,
      gross_total: 1231,
      vat_breakdown: [
        { rate: '20', gross: 123 },
        { rate: '7', gross: 1108 },
      ],
    })
    if ('error' in r) throw new Error(r.error)
    expect(r.report.period_month).toBe('2026-10')
    expect(r.report.gross_total).toBe(1231)
    expect(r.report.status).toBe('ok')
    expect(r.report.receipts_count).toBe(412)
  })

  it('różnica sumy stawek i brutto z raportu = do sprawdzenia', () => {
    const r = prepareCashReport({
      report_type: 'daily',
      date_from: '2026-10-05',
      date_to: '2026-10-05',
      gross_total: 500,
      vat_breakdown: [{ rate: '20', gross: 400 }],
    })
    if ('error' in r) throw new Error(r.error)
    expect(r.report.status).toBe('to_verify')
  })

  it('odrzuca raport bez dat albo bez kwot', () => {
    expect(
      'error' in
        prepareCashReport({
          report_type: 'monthly',
          date_from: '',
          date_to: '',
          vat_breakdown: [{ rate: '20', gross: 1 }],
        }),
    ).toBe(true)
    expect(
      'error' in
        prepareCashReport({
          report_type: 'monthly',
          date_from: '2026-10-01',
          date_to: '2026-10-31',
          vat_breakdown: [],
        }),
    ).toBe(true)
  })

  it('raporty dobowe sumują się w miesiąc, duplikat jest rozpoznany', () => {
    const a = {
      report_type: 'daily' as const,
      date_from: '2026-10-01',
      date_to: '2026-10-01',
      gross_total: 120,
      net_total: 100,
      vat_total: 20,
      receipts_count: 10,
      vat_breakdown: [{ rate: '20' as const, net: 100, vat: 20, gross: 120 }],
    }
    const b = { ...a, date_from: '2026-10-02', date_to: '2026-10-02', receipts_count: 5 }
    const s = sumCashReports([a, b])
    expect(s.gross).toBe(240)
    expect(s.receipts).toBe(15)
    expect(sameReport(a, { ...a })).toBe(true)
    expect(sameReport(a, b)).toBe(false)
  })
})
