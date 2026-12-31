import { describe, expect, it } from 'vitest'
import { cleanQuery, matchesAll, nipQuery, uniqueScreens } from '@/lib/search/core'
import { isSearchShortcut } from '@/components/search/command-search'

describe('wyszukiwarka Ctrl+K', () => {
  it('czyści zapytanie ze znaków psujących filtr', () => {
    expect(cleanQuery(' FV 1/2026, (abc)* 100% ')).toBe('FV 1/2026 abc 100')
  })
  it('rozpoznaje NIP z kreskami i PL', () => {
    expect(nipQuery('PL 123-456-78-90')).toBe('1234567890')
    expect(nipQuery('FV/12')).toBeNull()
  })
  it('dopasowuje słowa bez wielkości liter i polskich znaków', () => {
    expect(matchesAll('Składki i podatki klientów', 'skladki klient')).toBe(true)
    expect(matchesAll('Faktury z KSeF', 'ksef zakup')).toBe(false)
    expect(matchesAll('Biuro Łódź', 'lodz')).toBe(true)
  })
  it('ekrany bez powtórzeń', () => {
    expect(
      uniqueScreens([
        { title: 'A', href: '/a' },
        { title: 'A2', href: '/a' },
        { title: 'B', href: '/b' },
      ]).map(s => s.title),
    ).toEqual(['A', 'B'])
  })
  it('skrót Ctrl+K i Cmd+K', () => {
    const k = { key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }
    expect(isSearchShortcut(k)).toBe(true)
    expect(isSearchShortcut({ ...k, ctrlKey: false, metaKey: true })).toBe(true)
    expect(isSearchShortcut({ ...k, shiftKey: true })).toBe(false)
  })
})
