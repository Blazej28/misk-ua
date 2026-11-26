import { describe, expect, it } from 'vitest'
import { completeLine, mergeBreakdown, prepareCashReport, sameReport, sumCashReports } from '@/lib/cash-register/core'

describe('sprzedaż z kasy: przeliczenia', () => {
  it('z brutto liczy VAT jak kasa (od brutto)', () => {
    expect(completeLine({ rate: '23', gross: 123 })).toEqual({ rate: '23', net: 100, vat: 23, gross: 123 })
    expect(completeLine({ rate: '8', gross: 1080 })).toEqual({ rate: '8', net: 1000, vat: 80, gross: 1080 })
    expect(completeLine({ rate: 'zw', gross: 50 })).toEqual({ rate: 'zw', net: 50, vat: 0, gross: 50 })
  })

  it('rozpoznaje litery PTU i łączy stawki', () => {
    const l = mergeBreakdown([{ rate: 'A' as never, gross: 123 }, { rate: '23', gross: 246 }, { rate: 'B' as never, gross: 108 }])
    expect(l).toEqual([
      { rate: '23', net: 300, vat: 69, gross: 369 },
      { rate: '8', net: 100, vat: 8, gross: 108 },
    ])
  })

  it('raport miesięczny: miesiąc rozliczenia i sumy', () => {
    const r = prepareCashReport({ report_type: 'monthly', date_from: '2026-10-01', date_to: '2026-10-31', receipts_count: 412, gross_total: 1231, vat_breakdown: [{ rate: '23', gross: 123 }, { rate: '8', gross: 1108 }] })
    if ('error' in r) throw new Error(r.error)
    expect(r.report.period_month).toBe('2026-10')
    expect(r.report.gross_total).toBe(1231)
    expect(r.report.status).toBe('ok')
    expect(r.report.receipts_count).toBe(412)
  })

  it('różnica sumy stawek i brutto z raportu = do sprawdzenia', () => {
    const r = prepareCashReport({ report_type: 'daily', date_from: '2026-10-05', date_to: '2026-10-05', gross_total: 500, vat_breakdown: [{ rate: '23', gross: 400 }] })
    if ('error' in r) throw new Error(r.error)
    expect(r.report.status).toBe('to_verify')
  })

  it('odrzuca raport bez dat albo bez kwot', () => {
    expect('error' in prepareCashReport({ report_type: 'monthly', date_from: '', date_to: '', vat_breakdown: [{ rate: '23', gross: 1 }] })).toBe(true)
    expect('error' in prepareCashReport({ report_type: 'monthly', date_from: '2026-10-01', date_to: '2026-10-31', vat_breakdown: [] })).toBe(true)
  })

  it('raporty dobowe sumują się w miesiąc, duplikat jest rozpoznany', () => {
    const a = { report_type: 'daily' as const, date_from: '2026-10-01', date_to: '2026-10-01', gross_total: 123, net_total: 100, vat_total: 23, receipts_count: 10, vat_breakdown: [{ rate: '23' as const, net: 100, vat: 23, gross: 123 }] }
    const b = { ...a, date_from: '2026-10-02', date_to: '2026-10-02', receipts_count: 5 }
    const s = sumCashReports([a, b])
    expect(s.gross).toBe(246)
    expect(s.receipts).toBe(15)
    expect(sameReport(a, { ...a })).toBe(true)
    expect(sameReport(a, b)).toBe(false)
  })
})
