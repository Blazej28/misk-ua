import { describe, expect, it } from 'vitest'
import { searchVariants } from '@/lib/mail/search-variants'
import { matchesSearch } from '@/lib/search-text'

describe('Poczta – szukanie bez ogonków', () => {
  it('„pro” daje też „pró”, fraza z ogonkiem – wersję bez', () => {
    expect(searchVariants('pro', 6, 'aą oó')).toEqual(['pro', 'pró'])
    expect(searchVariants('Próba', 6, 'aą oó')).toEqual(['Próba', 'proba'])
    expect(searchVariants('  ', 6, 'oó')).toEqual([])
    expect(searchVariants('aaaaaaaaaa', 3, 'aą').length).toBe(3)
  })
  it('filtr listy ignoruje ogonki w obie strony', () => {
    expect(matchesSearch(['Protokół 112026'], 'protokol')).toBe(true)
    expect(matchesSearch(['protokol'], 'protokół')).toBe(true)
    expect(matchesSearch(['Próba'], 'pro')).toBe(true)
  })
})
