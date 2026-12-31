import { describe, expect, it } from 'vitest'
import {
  monthUnixRange,
  parseMessagingAnalytics,
  parsePricingAnalytics,
  sumByCategory,
  sumByDayCategory,
} from '@/lib/whatsapp/meta-costs-core'

const day1 = Date.UTC(2026, 11, 1) / 1000
const day2 = Date.UTC(2026, 11, 2) / 1000
const pricing = {
  pricing_analytics: {
    data: [
      {
        data_points: [
          {
            start: day1,
            end: day2,
            pricing_category: 'SERVICE',
            pricing_type: 'FREE_CUSTOMER_SERVICE',
            volume: 40,
            cost: 0,
          },
          { start: day1, end: day2, pricing_category: 'UTILITY', pricing_type: 'REGULAR', volume: 10, cost: 0.12 },
          {
            start: day2,
            end: day2 + 86400,
            pricing_category: 'UTILITY',
            pricing_type: 'REGULAR',
            volume: 5,
            cost: 0.06,
          },
          {
            start: day2,
            end: day2 + 86400,
            pricing_category: 'UTILITY',
            pricing_type: 'FREE_CUSTOMER_SERVICE',
            volume: 3,
            cost: 0,
          },
        ],
      },
    ],
  },
}

describe('koszty WhatsApp wg Meta', () => {
  it('czyta punkty pricing_analytics z dniem UTC', () => {
    const p = parsePricingAnalytics(pricing)
    expect(p).toHaveLength(4)
    expect(p[0]).toMatchObject({ day: '2026-12-01', category: 'SERVICE', volume: 40, cost: 0 })
    expect(parsePricingAnalytics({})).toEqual([])
  })
  it('sumuje kategorie: płatne, bezpłatne i koszt', () => {
    const c = sumByCategory(parsePricingAnalytics(pricing))
    expect(c[0]).toMatchObject({ category: 'UTILITY', volume: 18, paid: 15, free: 3, cost: 0.18 })
    expect(c[1]).toMatchObject({ category: 'SERVICE', volume: 40, paid: 0, free: 40, cost: 0 })
    expect(c[0].label).toContain('Użytkowe')
  })
  it('sumuje dzień i kategorię do zapisu dziennego', () => {
    const d = sumByDayCategory(parsePricingAnalytics(pricing))
    expect(d.find(x => x.day === '2026-12-02' && x.category === 'UTILITY')).toMatchObject({ volume: 8, cost: 0.06 })
  })
  it('czyta wysłane i dostarczone z analytics', () => {
    const s = parseMessagingAnalytics({
      analytics: { data_points: [{ start: day1, end: day2, sent: 7, delivered: 6 }] },
    })
    expect(s).toEqual([{ day: '2026-12-01', sent: 7, delivered: 6 }])
  })
  it('zakres miesiąca kończy się najpóźniej teraz', () => {
    const now = Date.UTC(2026, 11, 17, 12)
    expect(monthUnixRange('2026-12', now)).toEqual({ start: day1, end: now / 1000 })
    expect(monthUnixRange('2026-11', now).end).toBe(day1)
  })
})
