import { describe, expect, it, vi } from 'vitest'
import { isChristmasSeason, miskaImageSrc } from '@/lib/swieta'

describe('motyw świąteczny', () => {
  it('działa od 11 do 31 grudnia', () => {
    expect(isChristmasSeason(new Date(2026, 11, 10, 23, 59))).toBe(false)
    expect(isChristmasSeason(new Date(2026, 11, 11, 0, 0))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 24))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 31, 23, 59))).toBe(true)
    expect(isChristmasSeason(new Date(2027, 0, 1))).toBe(false)
    expect(isChristmasSeason(new Date(2027, 6, 20))).toBe(false)
    expect(isChristmasSeason(new Date(2027, 11, 20))).toBe(true)
  })

  it('podmienia obrazek MiSKi na wersję w czapce', () => {
    expect(miskaImageSrc('miska-avatar.webp', true)).toBe('/images/swieta/miska-avatar.webp')
    expect(miskaImageSrc('miska-avatar.webp', false)).toBe('/images/miska-avatar.webp')
  })
})

describe('MiSKa bez czapki Mikołaja', () => {
  it('w motywie „Święta” wygląda jak zwykle', async () => {
    vi.resetModules()
    vi.doMock('@/lib/season-theme-client', () => ({ useSeasonTheme: () => 'swieta' }))
    const { useChristmasSeason } = await import('@/lib/swieta')
    expect(useChristmasSeason()).toBe(false)
  })
})

describe('motywy sezonowe', () => {
  it('Niedziela Wielkanocna', async () => {
    const { easterSunday } = await import('@/lib/season-theme')
    const iso = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
    expect(iso(easterSunday(2026))).toBe('2026-4-5')
    expect(iso(easterSunday(2027))).toBe('2027-3-28')
    expect(iso(easterSunday(2028))).toBe('2028-4-16')
  })

  it('tryb automatyczny: Święta, Wielkanoc, reszta roku bez motywu', async () => {
    const { resolveSeason } = await import('@/lib/season-theme')
    expect(resolveSeason('auto', new Date(2026, 11, 11))).toBe('swieta')
    expect(resolveSeason('auto', new Date(2027, 2, 21))).toBe('wielkanoc') // Niedziela Palmowa 2027
    expect(resolveSeason('auto', new Date(2027, 2, 29))).toBe('wielkanoc') // Poniedziałek Wielkanocny
    expect(resolveSeason('auto', new Date(2027, 2, 30))).toBe(null)
    expect(resolveSeason('auto', new Date(2027, 6, 1))).toBe(null)
  })

  it('wyłączone i ręczny wybór mają pierwszeństwo przed kalendarzem', async () => {
    const { resolveSeason, parseSeasonMode } = await import('@/lib/season-theme')
    expect(resolveSeason('off', new Date(2026, 11, 24))).toBe(null)
    expect(resolveSeason('lato', new Date(2026, 11, 24))).toBe('lato')
    expect(parseSeasonMode('cokolwiek')).toBe('auto')
    expect(parseSeasonMode(null)).toBe('auto')
  })
})
