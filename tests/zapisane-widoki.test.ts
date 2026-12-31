import { describe, expect, it } from 'vitest'
import { LIST_FILTER_PARAMS } from '@/lib/list-scroll'
import { applyViewToSearch, cleanViewName, isSavedViewList, rowToView, viewFromSearch } from '@/lib/saved-views/core'

/** Zapisane widoki list faktur: zapis filtrów z adresu i odtworzenie ich jednym kliknięciem. */
describe('zapisane widoki – zapis z adresu', () => {
  it('bierze zakładkę i tylko filtry listy, bez firmy, back i otwartej faktury', () => {
    const v = viewFromSearch(
      '?tab=purchases&unpaid=1&m=2026-11&firma=abc&back=%2Fx&faktura=123&q=Orlen',
      LIST_FILTER_PARAMS,
      new Date(2026, 11, 17),
    )
    expect(v.tab).toBe('purchases')
    const sp = new URLSearchParams(v.query)
    expect(sp.get('unpaid')).toBe('1')
    expect(sp.get('m')).toBe('2026-11')
    expect(sp.get('q')).toBe('Orlen')
    expect(sp.has('firma')).toBe(false)
    expect(sp.has('back')).toBe(false)
    expect(sp.has('faktura')).toBe(false)
  })
  it('bieżący miesiąc nie jest zapisywany (widok zawsze na bieżący), inny miesiąc tak', () => {
    const now = new Date(2026, 11, 17)
    expect(new URLSearchParams(viewFromSearch('m=2026-12&unpaid=1', LIST_FILTER_PARAMS, now).query).has('m')).toBe(
      false,
    )
    expect(new URLSearchParams(viewFromSearch('m=2026-10&unpaid=1', LIST_FILTER_PARAMS, now).query).get('m')).toBe(
      '2026-10',
    )
  })
  it('ten sam zestaw filtrów w innej kolejności daje ten sam zapis', () => {
    const a = viewFromSearch('m=2026-11&unpaid=1', LIST_FILTER_PARAMS, new Date(2026, 11, 17))
    const b = viewFromSearch('unpaid=1&m=2026-11', LIST_FILTER_PARAMS, new Date(2026, 11, 17))
    expect(a).toEqual(b)
  })
})

describe('zapisane widoki – odtworzenie', () => {
  it('zastępuje stare filtry filtrami widoku, zostawia inne parametry (firma)', () => {
    const s = applyViewToSearch(
      '?tab=sales&q=stare&p=4&firma=abc&back=%2Fy',
      { tab: 'purchases', query: 'unpaid=1&m=2026-10' },
      LIST_FILTER_PARAMS,
    )
    const sp = new URLSearchParams(s)
    expect(sp.get('tab')).toBe('purchases')
    expect(sp.get('unpaid')).toBe('1')
    expect(sp.get('m')).toBe('2026-10')
    expect(sp.has('q')).toBe(false)
    expect(sp.has('p')).toBe(false)
    expect(sp.has('back')).toBe(false)
    expect(sp.get('firma')).toBe('abc')
  })
  it('nie przepuszcza parametrów spoza listy filtrów zapisanych w widoku', () => {
    const s = applyViewToSearch('', { tab: null, query: 'unpaid=1&firma=obca&faktura=1' }, LIST_FILTER_PARAMS)
    const sp = new URLSearchParams(s)
    expect(sp.get('unpaid')).toBe('1')
    expect(sp.has('firma')).toBe(false)
    expect(sp.has('faktura')).toBe(false)
  })
})

describe('zapisane widoki – walidacja', () => {
  it('nazwa: przycięta, bez pustych', () => {
    expect(cleanViewName('  Nieopłacone   listopad ')).toBe('Nieopłacone listopad')
    expect(cleanViewName('   ')).toBeNull()
    expect(cleanViewName(5)).toBeNull()
    expect(cleanViewName('x'.repeat(100))?.length).toBe(60)
  })
  it('tylko znane listy', () => {
    expect(isSavedViewList('faktury')).toBe(true)
    expect(isSavedViewList('board')).toBe(false)
    expect(isSavedViewList(null)).toBe(false)
  })
  it('widok Tablicy statusów (bez config.list) nie trafia na listę faktur', () => {
    expect(rowToView({ id: '1', name: 'Moje', config: { filter: 'x' } }, 'faktury')).toBeNull()
    expect(
      rowToView(
        { id: '2', name: 'Nieopłacone', config: { list: 'faktury', tab: 'purchases', query: 'unpaid=1' } },
        'faktury',
      ),
    ).toEqual({
      id: '2',
      name: 'Nieopłacone',
      tab: 'purchases',
      query: 'unpaid=1',
    })
  })
})
