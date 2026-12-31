import { describe, expect, it } from 'vitest'
import { applyNgoPlan, NGO_PLANS, NGO_START_LIMIT, ngoPlanFor } from '@/lib/billing/ngo-plan'
import { DEFAULT_PRICING } from '@/lib/billing/pricing'
import type { UsageCounts } from '@/lib/billing/usage'

const usage: UsageCounts = {
  subscription: 1,
  sales_invoices: 3,
  ksef_invoices: 12,
  cost_invoices: 14,
  whatsapp_in: 0,
  whatsapp_out: 0,
  whatsapp_notification: 0,
  whatsapp_marketing: 0,
  ai_input_tokens: 150_000,
  ai_output_tokens: 50_000,
  ai_tokens: 200_000,
  storage_bytes: 0,
}

describe('plany cenowe NGO', () => {
  it('plan tylko dla uproszczonej ewidencji, próg 25 tys. zł', () => {
    expect(ngoPlanFor({ accounting_records: 'kpir' }, 1000)).toBeNull()
    expect(ngoPlanFor(null, 1000)).toBeNull()
    expect(ngoPlanFor({ accounting_records: 'uepik' }, null)?.key).toBe('start')
    expect(ngoPlanFor({ accounting_records: 'uepik' }, NGO_START_LIMIT)?.key).toBe('start')
    expect(ngoPlanFor({ accounting_records: 'uepik' }, NGO_START_LIMIT + 0.01)?.key).toBe('organizacja')
  })

  it('179 zł rocznie = 14,92 zł miesięcznie', () => {
    expect(NGO_PLANS.organizacja.subscription_price).toBe(14.92)
    expect(NGO_PLANS.start.subscription_price).toBe(0)
  })

  it('odejmuje limity w cenie i zeruje KSeF', () => {
    const r = applyNgoPlan(usage, DEFAULT_PRICING, NGO_PLANS.start)
    expect(r.usage.cost_invoices).toBe(4)
    expect(r.usage.ai_tokens).toBe(100_000)
    expect(r.usage.ai_input_tokens + r.usage.ai_output_tokens).toBe(100_000)
    expect(r.pricing.subscription_price).toBe(0)
    expect(r.pricing.ksef_invoice_price).toBe(0)
    expect(r.pricing.cost_invoice_price).toBe(DEFAULT_PRICING.cost_invoice_price)
    const o = applyNgoPlan(usage, DEFAULT_PRICING, NGO_PLANS.organizacja)
    expect(o.usage.cost_invoices).toBe(0)
    expect(o.usage.ai_tokens).toBe(0)
    expect(o.pricing.subscription_price).toBe(14.92)
  })

  it('bez planu nic nie zmienia', () => {
    const r = applyNgoPlan(usage, DEFAULT_PRICING, null)
    expect(r.usage).toBe(usage)
    expect(r.pricing).toBe(DEFAULT_PRICING)
  })
})
