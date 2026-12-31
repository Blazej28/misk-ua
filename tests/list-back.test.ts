import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildListSearch, currentSearchParams, safeBack, withBack } from '@/lib/list-scroll'

const setLocation = (pathname: string, search: string) => vi.stubGlobal('window', { location: { pathname, search } })

afterEach(() => vi.unstubAllGlobals())

describe('powrót z dokumentu do listy faktur', () => {
  it('lista Zakupów zawsze ma tab=purchases, nawet gdy router ma jeszcze stare parametry', () => {
    // Router (stary render) widzi Sprzedaż z jej filtrami, adres już zmieniony na Zakupy
    setLocation('/invoices', '?tab=purchases&office=abc')
    const s = buildListSearch(new URLSearchParams('tab=sales&st=paid&ksef=sent'), 'purchases', [
      ['m', '2026-12'],
      ['q', ''],
      ['unpaid', '1'],
    ])
    const sp = new URLSearchParams(s)
    expect(sp.get('tab')).toBe('purchases')
    expect(sp.get('office')).toBe('abc')
    expect(sp.get('st')).toBeNull()
    expect(sp.get('ksef')).toBeNull()
    expect(sp.get('m')).toBe('2026-12')
    expect(sp.get('unpaid')).toBe('1')
    expect(sp.has('q')).toBe(false)
  })

  it('wejście z innego ekranu: pierwszy render ma w window stary adres, więc filtr z linku bierze z routera', () => {
    setLocation('/client', '')
    const router = new URLSearchParams('tab=purchases&po_terminie=1&m=all')
    expect(currentSearchParams(router, '/invoices').get('po_terminie')).toBe('1')
    setLocation('/invoices', '?tab=sales')
    expect(currentSearchParams(router, '/invoices').get('tab')).toBe('sales')
  })

  it('bez window (serwer) bierze parametry routera', () => {
    const s = buildListSearch(new URLSearchParams('tab=purchases&p=3'), 'purchases', [['p', '3']])
    expect(new URLSearchParams(s).get('p')).toBe('3')
  })

  it('withBack dokleja bieżący adres listy', () => {
    setLocation('/invoices', '?tab=purchases&m=2026-11&p=2')
    const href = withBack('/ksef/123?from=invoices')
    const sp = new URLSearchParams(href.split('?')[1])
    expect(href.startsWith('/ksef/123?')).toBe(true)
    expect(sp.get('from')).toBe('invoices')
    expect(sp.get('back')).toBe('/invoices?tab=purchases&m=2026-11&p=2')
  })

  it('safeBack przyjmuje tylko ścieżki w aplikacji', () => {
    expect(safeBack('/invoices?tab=purchases')).toBe('/invoices?tab=purchases')
    expect(safeBack('//evil.example')).toBeNull()
    expect(safeBack('https://evil.example')).toBeNull()
  })
})
