import { describe, expect, it } from 'vitest'
import { matchesSearch, normalizeSearchText } from '@/lib/search-text'

describe('wyszukiwanie po fragmencie (jak w Excelu)', () => {
  it('znajduje fragment ze środka nazwy, bez wielkości liter', () => {
    expect(matchesSearch('Gdynia - Chabrowa', 'Chabr')).toBe(true)
    expect(matchesSearch('Gdynia - Chabrowa', 'chabr')).toBe(true)
    expect(matchesSearch('Gdynia - Chabrowa', 'OWA')).toBe(true)
  })

  it('ignoruje polskie znaki', () => {
    expect(matchesSearch('Łódź - Piotrkowska', 'lodz')).toBe(true)
    expect(matchesSearch('Gdańsk Żabianka', 'zabian')).toBe(true)
    expect(matchesSearch('Gdansk', 'Gdańsk')).toBe(true)
    expect(normalizeSearchText('  ŚCIANA   Ęą ')).toBe('sciana ea')
  })

  it('słowa w dowolnej kolejności', () => {
    expect(matchesSearch('Gdynia - Chabrowa', 'chabr gdy')).toBe(true)
    expect(matchesSearch('Gdynia - Chabrowa', 'chabr sopot')).toBe(false)
  })

  it('szuka w kilku polach i przepuszcza puste zapytanie', () => {
    expect(matchesSearch(['Budowa', null, 'UM/12/2026'], '12/2026')).toBe(true)
    expect(matchesSearch('Cokolwiek', '   ')).toBe(true)
    expect(matchesSearch('Gdynia', 'sopot')).toBe(false)
  })
})

describe('sortByName', () => {
  it('sortuje po polsku, bez wielkości liter, liczby naturalnie', async () => {
    const { sortByName } = await import('@/lib/search-text')
    const names = [
      'Woda',
      'auta',
      'Łazienka',
      'Lakierowanie',
      'Ściany',
      'Serwis aut',
      'Etap 10',
      'Etap 2',
      'Ćwiczenia',
      'Czyszczenie',
    ]
    expect(sortByName(names.map(name => ({ name }))).map(x => x.name)).toEqual([
      'auta',
      'Czyszczenie',
      'Ćwiczenia',
      'Etap 2',
      'Etap 10',
      'Lakierowanie',
      'Łazienka',
      'Serwis aut',
      'Ściany',
      'Woda',
    ])
  })
})
