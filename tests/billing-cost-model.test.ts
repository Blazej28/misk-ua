import { describe, expect, it } from 'vitest'
import { cleanCostModel, computePrices, DEFAULT_COST_MODEL, toPricing, type CostModel } from '@/lib/billing/cost-model'

const base: CostModel = {
  ...DEFAULT_COST_MODEL,
  usd_pln: 4,
  vercel_usd: 50,
  vercel_build_usd: 0,
  supabase_usd: 50,
  ai_untracked_usd: 0,
  other_pln: 0,
  work_hours: 100,
  work_rate_pln: 100,
  work_months: 10, // 1000 zł / mies.
  subscriptions_pln: 0,
  ai_usd_per_1m: 4, // 0,016 zł / 1000 tokenów
  invoice_kb: 1024, // 1 MB
  storage_usd_gb_month: 1,
  archive_years: 5,
  backup_factor: 2,
  margin: 1.5,
  weights: { sales_invoice: 1, cost_invoice: 1, whatsapp_in: 0, whatsapp_out: 0, ai_1k_tokens: 0 },
  wa_out_direct_pln: 0.1,
}

describe('kalkulator cennika zużycia', () => {
  it('liczy podstawę, koszty bezpośrednie i marżę', () => {
    const r = computePrices(base, {
      sales_invoice: 100,
      cost_invoice: 300,
      whatsapp_in: 0,
      whatsapp_out: 10,
      ai_1k_tokens: 500,
    })
    expect(r.server_pln).toBe(400)
    expect(r.work_pln).toBe(1000)
    expect(r.pool_pln).toBe(1400)
    expect(r.base_pln).toBe(3.5) // 1400 / 400 faktur
    const sales = r.rows.find(x => x.item === 'sales_invoice')!
    // archiwum: 1/1024 GB × 1 USD × 60 mies. × 2 kopie × 4 zł
    expect(sales.archive).toBeCloseTo(0.4688, 4)
    expect(sales.price).toBeCloseTo((3.5 + 0.46875) * 1.5, 3)
    const ai = r.rows.find(x => x.item === 'ai_1k_tokens')!
    expect(ai.price).toBeCloseTo(0.024, 4)
    expect(r.rows.find(x => x.item === 'whatsapp_out')!.price).toBeCloseTo(0.15, 4)
    expect(toPricing(r).sales_invoice_price).toBe(sales.price)
  })

  it('abonamenty pomniejszają koszty do rozłożenia', () => {
    const r = computePrices(
      { ...base, subscriptions_pln: 2000 },
      { sales_invoice: 10, cost_invoice: 0, whatsapp_in: 0, whatsapp_out: 0, ai_1k_tokens: 0 },
    )
    expect(r.pool_pln).toBe(0)
    expect(r.base_pln).toBe(0)
  })

  it('bez zużycia podstawa jest zerem, a nie nieskończonością', () => {
    const r = computePrices(base, {
      sales_invoice: 0,
      cost_invoice: 0,
      whatsapp_in: 0,
      whatsapp_out: 0,
      ai_1k_tokens: 0,
    })
    expect(r.base_pln).toBe(0)
    expect(r.rows.every(x => Number.isFinite(x.price))).toBe(true)
  })

  it('czyści dane z formularza', () => {
    const m = cleanCostModel({ usd_pln: '3,9', margin: '0', work_hours: '-5', weights: { cost_invoice: '1,5' } })
    expect(m.usd_pln).toBe(3.9)
    expect(m.margin).toBe(DEFAULT_COST_MODEL.margin)
    expect(m.work_hours).toBe(0)
    expect(m.weights.cost_invoice).toBe(1.5)
    expect(m.weights.sales_invoice).toBe(DEFAULT_COST_MODEL.weights.sales_invoice)
  })
})
