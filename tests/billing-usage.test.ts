import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { normalizePhone, phoneVariants } from '@/lib/phone'
import {
  cleanPricing,
  cleanUsageItems,
  periodOf,
  previousMonth,
  usageLines,
  usageQuantity,
  EMPTY_PRICING,
  DEFAULT_PRICING,
  USAGE_ITEMS,
} from '@/lib/billing/usage'

describe('normalizePhone', () => {
  it('numer krajowy (UA) bez kierunkowego dostaje +380', () => {
    expect(normalizePhone('671 234 567')).toBe('+380671234567')
    expect(normalizePhone('067 123 45 67')).toBe('+380671234567')
    expect(normalizePhone('380671234567')).toBe('+380671234567')
    expect(normalizePhone('00380671234567')).toBe('+380671234567')
  })
  it('polskie numery z kierunkowym zostają +48…', () => {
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
    expect(phoneVariants('+380671234567')).toEqual(['+380671234567', '380671234567', '671234567', '0671234567'])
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
    subscription: 1,
    sales_invoices: 12,
    ksef_invoices: 30,
    cost_invoices: 0,
    whatsapp_in: 40,
    whatsapp_out: 38,
    whatsapp_notification: 0,
    whatsapp_marketing: 0,
    ai_input_tokens: 10_000,
    ai_output_tokens: 2_001,
    ai_tokens: 12_001,
    storage_bytes: 3 * 1024 * 1024,
  }
  const pricing = {
    ...EMPTY_PRICING,
    sales_invoice_price: 0.5,
    cost_invoice_price: 0.5,
    whatsapp_in_price: 0.05,
    ai_1k_tokens_price: 0.1,
  }

  it('tokeny liczone w tysiącach w górę', () => {
    expect(usageQuantity('ai_tokens', usage)).toBe(13)
  })
  it('pomija zero zużycia i zero ceny', () => {
    const lines = usageLines(
      ['sales_invoices', 'cost_invoices', 'whatsapp_in', 'whatsapp_out', 'ai_tokens'],
      usage,
      pricing,
      '2026-10',
    )
    expect(lines.map(l => l.item)).toEqual(['sales_invoices', 'whatsapp_in', 'ai_tokens'])
    expect(lines[0]).toMatchObject({
      name: 'Wystawienie faktury sprzedaży (10/2026)',
      quantity: 12,
      unit_price: 0.5,
      unit: 'szt.',
    })
    expect(lines[2]).toMatchObject({ quantity: 13, unit: 'tys. tokenów' })
  })
  it('przechowywanie w GB w górę do 0,01, abonament 0/1', () => {
    expect(usageQuantity('storage_gb', usage)).toBe(0.01)
    expect(usageQuantity('storage_gb', { ...usage, storage_bytes: 0 })).toBe(0)
    expect(usageQuantity('storage_gb', { ...usage, storage_bytes: 1.5 * 1024 ** 3 })).toBe(1.5)
    expect(usageQuantity('subscription', usage)).toBe(1)
  })
  it('docelowy cennik: wszystkie pozycje na fakturze', () => {
    const lines = usageLines([...USAGE_ITEMS], usage, DEFAULT_PRICING, '2026-10')
    expect(lines.map(l => l.item)).toEqual([
      'subscription',
      'sales_invoices',
      'ksef_invoices',
      'whatsapp_in',
      'whatsapp_out',
      'ai_tokens',
      'storage_gb',
    ])
    const total = lines.reduce((a, l) => a + l.quantity * l.unit_price, 0)
    // 49 + 12×0,50 + 30×0,20 + 40×0,05 + 38×0,05 + 13×0,03 + 0,01×2
    expect(Math.round(total * 100) / 100).toBe(65.31)
    expect(lines[0]).toMatchObject({ name: 'Abonament aplikacji (10/2026)', quantity: 1, unit: 'mies.' })
  })
  it('czyści listę rodzajów i cennik', () => {
    expect(cleanUsageItems(['whatsapp_in', 'hack', 'ai_tokens'])).toEqual(['whatsapp_in', 'ai_tokens'])
    expect(cleanUsageItems('x')).toEqual([])
    expect(cleanPricing({ sales_invoice_price: '0,25' })).toMatchObject({
      sales_invoice_price: 0.25,
      ai_1k_tokens_price: 0,
    })
    expect(cleanPricing({ whatsapp_in_price: -1 })).toHaveProperty('error')
  })
})
