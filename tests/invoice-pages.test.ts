import { describe, expect, it } from 'vitest'
import { planPages } from '@/lib/invoicing/element-pdf'
import { planA4Pages } from '@/lib/print/a4-plan'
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

describe('kartki A4 faktury (podgląd = PDF = druk)', () => {
  // Tabela pozycji: nagłówek 200–230, wiersze co 30 px do 1730, potem podsumowanie (blok) 1740–1900
  const rows = Array.from({ length: 50 }, (_, i) => 230 + i * 30)
  const head = { headBottom: 230, bottom: 1730, height: 30 }
  const candidates = [...rows, 1730, 1740, 1900]

  it('druga strona zaczyna się od powtórzonego nagłówka tabeli i ma o tyle mniej miejsca', () => {
    const pages = planA4Pages(1900, 1000, candidates, [head])
    expect(pages.length).toBe(2)
    expect(pages[0].head).toBeNull()
    expect(rows).toContain(pages[0].to)
    expect(pages[1].head).toBe(0)
    expect(pages[1].to - pages[1].from + head.height).toBeLessThanOrEqual(1000)
  })

  it('trzy strony przy wielu pozycjach, bez cięcia tuż pod nagłówkiem', () => {
    const pages = planA4Pages(1900, 700, candidates, [head])
    expect(pages.length).toBe(3)
    for (const p of pages) expect(p.to).not.toBe(head.headBottom)
    expect(pages[pages.length - 1].to).toBe(1900)
  })

  it('nie tnie w środku bloku (podsumowanie, płatności)', () => {
    // Blok 100–300 z wierszami w środku: granice tylko na krawędziach bloku
    const pages = planA4Pages(520, 250, [100, 300, 520], [])
    expect(pages.map(p => p.to)).toEqual([100, 300, 520])
  })
})
