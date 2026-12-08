import { describe, it, expect } from 'vitest'
import {
  cleanOfficeCommissionSettings,
  commissionAmount,
  commissionPlan,
  correctionLines,
  homeNet,
  parseOfficeCommissionSettings,
} from '@/lib/office-commission/core'

describe('prowizja MiSK od faktur biur', () => {
  it('domyślnie wyłączona, 11%', () => {
    const s = parseOfficeCommissionSettings(null)
    expect(s.enabled).toBe(false)
    expect(s.pct).toBe(11)
  })

  it('100 klientów po 50 zł netto = 550 zł prowizji', () => {
    expect(commissionAmount(50, 11) * 100).toBeCloseTo(550, 2)
  })

  it('faktura VAT biura daje prowizję, szkic i anulowana nie', () => {
    expect(commissionPlan({ kind: 'VAT', status: 'issued', baseNet: 1000, pct: 11 })).toEqual({ delta: 110 })
    expect(commissionPlan({ kind: 'VAT', status: 'draft', baseNet: 1000, pct: 11 })).toBeNull()
    expect(commissionPlan({ kind: 'VAT', status: 'cancelled', baseNet: 1000, pct: 11 })).toBeNull()
    expect(commissionPlan({ kind: 'PRO', status: 'issued', baseNet: 1000, pct: 11 })).toBeNull()
  })

  it('korekta faktury biura zmniejsza prowizję, najwyżej do zera', () => {
    expect(commissionPlan({ kind: 'KOR', status: 'issued', baseNet: -200, pct: 11 })).toEqual({ delta: -22 })
    expect(correctionLines(110, -22)).toEqual({ before: 110, after: 88 })
    expect(correctionLines(110, -500)).toEqual({ before: 110, after: 0 })
  })

  it('faktura w walucie obcej przeliczana kursem z faktury', () => {
    expect(homeNet({ net_total: 100, currency: 'EUR', exchange_rate: 4.25 }, 'PLN')).toBe(425)
    expect(homeNet({ net_total: 100, currency: 'PLN' }, 'PLN')).toBe(100)
    expect(Number.isNaN(homeNet({ net_total: 100, currency: 'EUR', exchange_rate: null }, 'PLN'))).toBe(true)
  })

  it('walidacja ustawień', () => {
    expect(cleanOfficeCommissionSettings({ pct: '11', startDate: '2026-12-08', enabled: true })).toMatchObject({ pct: 11, enabled: true })
    expect(cleanOfficeCommissionSettings({ pct: 120, startDate: '2026-12-08' })).toHaveProperty('error')
  })
})
