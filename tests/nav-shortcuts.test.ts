import { describe, expect, it } from 'vitest'
import { sanitizeShortcuts, shortcutsWithDefaults } from '@/lib/nav-shortcuts-core'

describe('sanitizeShortcuts', () => {
  it('zawsze zwraca 8 miejsc', () => {
    expect(sanitizeShortcuts(null)).toEqual(Array(8).fill(null))
    expect(sanitizeShortcuts([{ href: '/invoices', title: 'Faktury' }])).toEqual([
      { href: '/invoices', title: 'Faktury' },
      ...Array(7).fill(null),
    ])
  })
  it('odrzuca adresy spoza aplikacji i ucina nadmiar', () => {
    const r = sanitizeShortcuts([
      { href: 'https://zly.pl' },
      { href: '//zly.pl' },
      { href: '/ok' },
      null,
      { href: '/piaty' },
      ...Array(10).fill({ href: '/dalej' }),
    ])
    expect(r.slice(0, 5)).toEqual([
      null,
      null,
      { href: '/ok', title: '/ok' },
      null,
      { href: '/piaty', title: '/piaty' },
    ])
    expect(r).toHaveLength(8)
  })
})

describe('Zawsze co najmniej 4 skróty w górnym pasku', () => {
  const sug = [
    { href: '/', title: 'Dziś' },
    { href: '/ksef', title: 'Faktury z KSeF' },
    { href: '/companies', title: 'Klienci' },
    { href: '/rozliczenie', title: 'Rozliczenie' },
    { href: '/kalendarz', title: 'Kalendarz' },
  ]
  it('puste z pierwszych 4 miejsc wypełniają podpowiedzi bez powtórek; dalsze miejsca zostają puste', () => {
    const saved = sanitizeShortcuts([null, { href: '/ksef', title: 'KSeF' }])
    const r = shortcutsWithDefaults(saved, sug)
    expect(r.slice(0, 4).map(x => x.shortcut?.href)).toEqual(['/', '/ksef', '/companies', '/rozliczenie'])
    expect(r.slice(0, 4).map(x => x.suggested)).toEqual([true, false, true, true])
    expect(r.slice(4).every(x => x.shortcut === null)).toBe(true)
  })
  it('mało podpowiedzi – reszta miejsc pusta', () => {
    const r = shortcutsWithDefaults(sanitizeShortcuts(null), sug.slice(0, 1))
    expect(r.filter(x => x.shortcut).length).toBe(1)
  })
})
