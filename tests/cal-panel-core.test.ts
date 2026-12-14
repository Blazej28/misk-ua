import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  cleanKey,
  countByDay,
  DEFAULT_LAYOUT,
  monthGrid,
  moveSection,
  normalizeLayout,
  visibleItems,
  weekStart,
  type CalItem,
} from '@/lib/cal-panel/core'

describe('panel kalendarza – układ', () => {
  it('domyślnie po prawej: nieobecności, miesiąc, potem tydzień', () => {
    const l = normalizeLayout(null)
    expect(l.side).toBe('right')
    expect(l.order).toEqual(['absences', 'month', 'week'])
    expect(l.sources.google).toBe(true)
  })
  it('naprawia zły układ i uzupełnia brakujące sekcje', () => {
    const l = normalizeLayout({ side: 'top', order: ['week', 'week', 'x'], hidden: ['month', 'week'], sources: { google: false } })
    expect(l.side).toBe('right')
    expect(l.order).toEqual(['absences', 'week', 'month']) // nowa sekcja nieobecności na górze
    expect(l.hidden).toEqual(['month', 'week'])
    expect(l.sources).toEqual({ ...DEFAULT_LAYOUT.sources, google: false })
  })
  it('przesuwa sekcje', () => {
    expect(moveSection(DEFAULT_LAYOUT, 'week', -1).order).toEqual(['absences', 'week', 'month'])
    expect(moveSection(DEFAULT_LAYOUT, 'absences', -1)).toBe(DEFAULT_LAYOUT)
  })
  it('nie da się schować wszystkich sekcji', () => {
    expect(normalizeLayout({ hidden: ['absences', 'month', 'week'] }).hidden).toEqual([])
  })
})

describe('panel kalendarza – daty', () => {
  it('tydzień od poniedziałku', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-14') // poniedziałek
    expect(weekStart('2026-12-20')).toBe('2026-12-14') // niedziela
    expect(weekStart('2027-01-01')).toBe('2026-12-28')
  })
  it('siatka miesiąca: 42 dni od poniedziałku', () => {
    const g = monthGrid('2026-12-14')
    expect(g).toHaveLength(42)
    expect(g[0]).toBe('2026-11-30')
    expect(g[41]).toBe('2027-01-10')
  })
  it('przeskok miesięcy i dni', () => {
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-01')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
  })
})

describe('panel kalendarza – zadania', () => {
  const items: CalItem[] = [
    { key: 'g:1', date: '2026-12-15', time: '10:00', title: 'Spotkanie', kind: 'google', done: false },
    { key: 't:1', date: '2026-12-15', title: 'VAT', kind: 'tax', done: true },
    { key: 'r:1', date: '2026-12-14', time: '08:00', title: 'Zadzwoń', kind: 'reminder', done: false },
  ]
  it('sortuje i filtruje wg źródeł i zrobionych', () => {
    expect(visibleItems(items, DEFAULT_LAYOUT).map(i => i.key)).toEqual(['r:1', 't:1', 'g:1'])
    expect(visibleItems(items, { ...DEFAULT_LAYOUT, showDone: false }).map(i => i.key)).toEqual(['r:1', 'g:1'])
    expect(
      visibleItems(items, { ...DEFAULT_LAYOUT, sources: { ...DEFAULT_LAYOUT.sources, google: false } }).map(i => i.key),
    ).toEqual(['r:1', 't:1'])
  })
  it('liczy otwarte w dniu', () => {
    expect(countByDay(items).get('2026-12-15')?.open).toBe(1)
  })
  it('klucz zadania', () => {
    expect(cleanKey('tax:VAT-7:11/2026:2026-12-29')).toBe('tax:VAT-7:11/2026:2026-12-29')
    expect(cleanKey('x y')).toBeNull()
    expect(cleanKey('')).toBeNull()
  })
})
