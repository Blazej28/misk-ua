import { describe, expect, it } from 'vitest'
import { planPages } from '@/lib/invoicing/element-pdf'
import { A4_HEIGHT_PER_WIDTH, shouldSqueeze } from '@/components/invoicing/invoice-preview'

describe('faktura na stronach A4', () => {
  const W = 794
  const page = W * A4_HEIGHT_PER_WIDTH

  it('ściska fakturę tylko, gdy wystaje nieco poza jedną stronę', () => {
    expect(shouldSqueeze(page - 10, W)).toBe(false) // mieści się – bez zmian
    expect(shouldSqueeze(page * 1.1, W)).toBe(true) // trochę za długa – ściśnięta
    expect(shouldSqueeze(page * 1.6, W)).toBe(false) // dużo pozycji – zwykły układ, kilka stron
  })

  it('jedna strona, gdy wszystko się mieści', () => {
    expect(planPages(1000, 1150, [100, 500, 1000])).toEqual([[0, 1000]])
  })

  it('dzieli strony na granicy wiersza, nie w połowie pozycji', () => {
    const rows = Array.from({ length: 40 }, (_, i) => 300 + i * 30) // wiersze co 30 px
    const pages = planPages(1700, 1150, rows)
    expect(pages.length).toBe(2)
    expect(rows).toContain(pages[0][1])
    expect(pages[0][1]).toBeLessThanOrEqual(1150)
    expect(pages[1]).toEqual([pages[0][1], 1700])
  })

  it('bez granic w zasięgu tnie na pełnej wysokości strony', () => {
    expect(planPages(2000, 1000, [50])).toEqual([
      [0, 1000],
      [1000, 2000],
    ])
  })
})
