import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { arrange, BOARDS, cleanLayouts, EMPTY_LAYOUT, moveTo } from '@/lib/pulpit/core'
import { groupsFor } from '@/lib/si-msk/tool-groups'

describe('Ułóż pulpit', () => {
  it('domyślnie historia rozliczeń jest na końcu i zwinięta, podatki rozwinięte', () => {
    const cards = arrange('firma')
    expect(cards.at(-1)).toMatchObject({ id: 'rozliczenia', folded: true, hidden: false })
    expect(cards.find(c => c.id === 'do-zaplaty')).toMatchObject({ folded: false })
  })

  it('pamięta kolejność, ukrycie i rozwinięcie', () => {
    const order = moveTo(
      arrange('biuro').map(c => c.id),
      'klienci',
      0,
    )
    const cards = arrange('biuro', { order, hidden: ['kafelki'], folded: { 'na-dzis': true } })
    expect(cards[0].id).toBe('klienci')
    expect(cards).toHaveLength(BOARDS.biuro.length)
    expect(cards.find(c => c.id === 'kafelki')?.hidden).toBe(true)
    expect(cards.find(c => c.id === 'na-dzis')?.folded).toBe(true)
    expect(arrange('firma', { ...EMPTY_LAYOUT, folded: { rozliczenia: false } }).at(-1)?.folded).toBe(false)
  })

  it('nowa karta staje za swoją poprzedniczką, a nie na końcu', () => {
    const order = arrange('biuro').flatMap(c => (c.id === 'propozycje' ? [] : [c.id]))
    const ids = arrange('biuro', { ...EMPTY_LAYOUT, order }).map(c => c.id)
    expect(ids.indexOf('propozycje')).toBe(ids.indexOf('na-dzis') + 1)
  })

  it('odrzuca nieznane karty i śmieci', () => {
    expect(cleanLayouts(null)).toEqual({})
    expect(
      cleanLayouts({
        firma: { order: ['miesiac', 'miesiac', 'x', 1], hidden: 'nie', folded: { miesiac: 'tak', braki: true } },
        inny: {},
      }),
    ).toEqual({ firma: { order: ['miesiac'], hidden: [], folded: { braki: true } } })
  })

  it.skipIf(IS_UA)('pytanie o BHP i obowiązki włącza narzędzie z listą firmy', () => {
    for (const q of ['Co z moim BHP?', 'jakie mam obowiązki', 'čo vyžaduje RÚVZ?', 'aké mám povinnosti?'])
      expect(groupsFor(q)).toContain('firma')
  })
})
