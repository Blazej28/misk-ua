import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { normalizePhone, phoneVariants } from '@/lib/phone'
import { cleanPricing, cleanUsageItems, periodOf, previousMonth, usageLines, usageQuantity, EMPTY_PRICING } from '@/lib/billing/usage'

describe('normalizePhone', () => {
  it('ujednolica polskie numery do +48…', () => {
    expect(normalizePhone('600 123 456')).toBe('+48600123456')
    expect(normalizePhone('+48 600-123-456')).toBe('+48600123456')
    expect(normalizePhone('48600123456')).toBe('+48600123456')
    expect(normalizePhone('0048600123456')).toBe('+48600123456')
    expect(normalizePhone('whatsapp:+48600123456')).toBe('+48600123456')
  })
  it('przyjmuje numery zagraniczne z +', () => {
    expect(normalizePhone('+44 7700 900123')).toBe('+447700900123')
  })
  it('odrzuca śmieci', () => {
    expect(normalizePhone('abc')).toBeNull()
    expect(normalizePhone('12345')).toBeNull()
    expect(normalizePhone('')).toBeNull()
    expect(normalizePhone(undefined)).toBeNull()
  })
  it('warianty zapisu w bazie', () => {
    expect(phoneVariants('+48600123456')).toEqual(['+48600123456', '48600123456', '600123456'])
  })
})

describe('okresy', () => {
  it('poprzedni miesiąc i zakres dat', () => {
    expect(previousMonth('2026-01-05')).toBe('2025-12')
    expect(previousMonth('2026-11-23')).toBe('2026-10')
    expect(periodOf('2026-12')).toEqual({ month: '2026-12', from: '2026-12-01', to: '2027-01-01' })
  })
})

describe('pozycje zużycia', () => {
  const usage = {
    sales_invoices: 12,
    cost_invoices: 0,
    whatsapp_in: 40,
    whatsapp_out: 38,
    ai_input_tokens: 10_000,
    ai_output_tokens: 2_001,
    ai_tokens: 12_001,
  }
  const pricing = { ...EMPTY_PRICING, sales_invoice_price: 0.5, cost_invoice_price: 0.5, whatsapp_in_price: 0.05, ai_1k_tokens_price: 0.1 }

  it('tokeny liczone w tysiącach w górę', () => {
    expect(usageQuantity('ai_tokens', usage)).toBe(13)
  })
  it('pomija zero zużycia i zero ceny', () => {
    const lines = usageLines(['sales_invoices', 'cost_invoices', 'whatsapp_in', 'whatsapp_out', 'ai_tokens'], usage, pricing, '2026-10')
    expect(lines.map(l => l.item)).toEqual(['sales_invoices', 'whatsapp_in', 'ai_tokens'])
    expect(lines[0]).toMatchObject({ name: 'Faktury sprzedaży (10/2026)', quantity: 12, unit_price: 0.5, unit: 'szt.' })
    expect(lines[2]).toMatchObject({ quantity: 13, unit: 'tys. tokenów' })
  })
  it('czyści listę rodzajów i cennik', () => {
    expect(cleanUsageItems(['whatsapp_in', 'hack', 'ai_tokens'])).toEqual(['whatsapp_in', 'ai_tokens'])
    expect(cleanUsageItems('x')).toEqual([])
    expect(cleanPricing({ sales_invoice_price: '0,25' })).toMatchObject({ sales_invoice_price: 0.25, ai_1k_tokens_price: 0 })
    expect(cleanPricing({ whatsapp_in_price: -1 })).toHaveProperty('error')
  })
})
