import { describe, expect, it } from 'vitest'
import { BUSINESS_TIPS } from '@/lib/nightshift/tips'

describe('szanse z nocnego przeglądu', () => {
  it('mają niepowtarzalne id i poprawne daty', () => {
    expect(new Set(BUSINESS_TIPS.map(t => t.id)).size).toBe(BUSINESS_TIPS.length)
    for (const t of BUSINESS_TIPS)
      for (const d of [t.date, t.postedAt]) if (d) expect(new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10)).toBe(d)
  })

  it('są ułożone od najnowszych i mają najwyżej jedną największą szansę na dzień', () => {
    const dates = BUSINESS_TIPS.map(t => t.date)
    expect(dates).toEqual([...dates].sort().reverse())
    const top = BUSINESS_TIPS.filter(t => t.top).map(t => t.date)
    expect(new Set(top).size).toBe(top.length)
  })
})
