import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { costUsd, modelKey, MODEL_PRICES } from '@/lib/si-msk/pricing'
import { costReportCsv, isMonth, type CostReport } from '@/lib/si-msk/cost-report'

describe('cennik MiSKi', () => {
  it('rozpoznaje nazwy modeli z bramki i z API', () => {
    expect(modelKey('anthropic/claude-haiku-5.5')).toBe('claude-haiku-5.5')
    expect(modelKey('claude-sonnet-5-5')).toBe('claude-sonnet-5.5')
    expect(modelKey('anthropic/claude-sonnet-4-6-20260101')).toBe('claude-sonnet-4.6')
    expect(modelKey(null)).toBe('nieznany')
  })

  it('liczy koszt z tokenów wejścia i wyjścia', () => {
    const p = MODEL_PRICES['claude-sonnet-5.5']
    expect(costUsd('anthropic/claude-sonnet-5.5', 1_000_000, 1_000_000)).toBeCloseTo(p.input + p.output)
    expect(costUsd('anthropic/claude-haiku-5.5', 100_000, 10_000)).toBeCloseTo(0.1 * 0.1 + 0.01 * 0.5)
    expect(costUsd('jakis-inny-model', 1000, 1000)).toBeNull()
  })
})

describe('raport kosztu MiSKi', () => {
  it('sprawdza format miesiąca', () => {
    expect(isMonth('2026-11')).toBe(true)
    expect(isMonth('2026-13')).toBe(false)
  })

  it('CSV dla polskiego Excela: średnik, przecinek, BOM', () => {
    const r: CostReport = {
      month: '2026-11',
      rate: { usd_pln: 3.6512, date: '2026-11-26', table: '229/A/NBP/2026', source: 'nbp' },
      companies: [
        {
          company_id: 'company-1',
          company_name: 'Firma "A"',
          questions: 3,
          whatsapp: 2,
          app: 1,
          no_tokens: 0,
          input_tokens: 30000,
          output_tokens: 2000,
          models: [
            {
              model: 'claude-haiku-5.5',
              label: 'Claude Haiku 5.5',
              questions: 3,
              input_tokens: 30000,
              output_tokens: 2000,
              usd: 0.004,
            },
          ],
          usd: 0.004,
          pln: 0.0146,
          unpriced: false,
        },
      ],
      platform: { questions: 0, input_tokens: 0, output_tokens: 0, usd: 0, pln: 0 },
      totals: { questions: 3, input_tokens: 30000, output_tokens: 2000, usd: 0.004, pln: 0.0146 },
    }
    const csv = costReportCsv(r)
    expect(csv.startsWith('﻿')).toBe(true)
    const row = csv.split('\r\n')[1]
    expect(row).toContain('"Firma ""A"""')
    expect(row).toContain(';0,0040;3,6512;2026-11-26;0,01')
  })
})
