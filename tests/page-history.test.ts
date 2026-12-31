import { describe, expect, it } from 'vitest'
import { backTarget, nextHistory, PAGE_HISTORY_MAX, readHistory } from '@/lib/nav/page-history-core'

describe('Logo MiSK = „Wstecz” (historia stron programu)', () => {
  it('dokłada kolejne strony i zdejmuje przy powrocie', () => {
    let h: string[] = []
    for (const u of ['/', '/rozliczenie', '/rozliczenie?sekcja=zus']) h = nextHistory(h, u)
    expect(h).toEqual(['/', '/rozliczenie', '/rozliczenie?sekcja=zus'])
    h = nextHistory(h, '/rozliczenie') // cofnięcie
    expect(h).toEqual(['/', '/rozliczenie'])
    h = nextHistory(h, '/rozliczenie') // odświeżenie tej samej strony
    expect(h).toEqual(['/', '/rozliczenie'])
  })

  it('cofa w programie, a bez historii prowadzi na stronę główną (nie wychodzi z programu)', () => {
    expect(backTarget(['/', '/invoices'], '/')).toBe('back')
    expect(backTarget(['/invoices'], '/client')).toBe('/client')
    expect(backTarget([], '/')).toBe('/')
  })

  it('pamięta najwyżej ostatnie strony i odrzuca śmieci z pamięci', () => {
    let h: string[] = []
    for (let i = 0; i < PAGE_HISTORY_MAX + 20; i++) h = nextHistory(h, `/p${i}`)
    expect(h).toHaveLength(PAGE_HISTORY_MAX)
    expect(h.at(-1)).toBe(`/p${PAGE_HISTORY_MAX + 19}`)
    expect(readHistory('["/a", 5, "https://zly.example", "/b"]')).toEqual(['/a', '/b'])
    expect(readHistory('nie-json')).toEqual([])
  })
})
