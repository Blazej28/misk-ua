import { describe, expect, it } from 'vitest'
import { inIssuePeriod, inSalePeriod, saleDay, saleOrIssueFilter } from '@/lib/invoicing/sale-period'

describe('okres sprzedaży', () => {
  const nov = { sale_date: '2026-11-30', issue_date: '2026-12-01' }
  it('liczy miesiąc wg daty sprzedaży, VAT wg daty wystawienia', () => {
    expect(inSalePeriod(nov, '2026-11-01', '2026-11-30')).toBe(true)
    expect(inSalePeriod(nov, '2026-12-01', '2026-12-31')).toBe(false)
    expect(inIssuePeriod(nov, '2026-12-01', '2026-12-31')).toBe(true)
  })
  it('bez daty sprzedaży bierze datę wystawienia', () => {
    expect(saleDay({ sale_date: null, issue_date: '2026-12-04' })).toBe('2026-12-04')
    expect(inSalePeriod({ issue_date: '2026-12-04' }, '2026-12-01', '2026-12-31')).toBe(true)
  })
  it('filtr pobiera oba okresy', () => {
    expect(saleOrIssueFilter('2026-12-01', '2026-12-31')).toBe(
      'and(sale_date.gte.2026-12-01,sale_date.lte.2026-12-31),and(issue_date.gte.2026-12-01,issue_date.lte.2026-12-31)',
    )
  })
})
