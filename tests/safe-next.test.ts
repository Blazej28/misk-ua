import { describe, expect, it } from 'vitest'
import { safeNextPath } from '@/lib/auth/safe-next'

describe('safeNextPath (przekierowanie po logowaniu)', () => {
  it('przepuszcza ścieżki w aplikacji', () => {
    expect(safeNextPath('/join/abc')).toBe('/join/abc')
    expect(safeNextPath('/zaloz-firme?x=1')).toBe('/zaloz-firme?x=1')
  })
  it('odrzuca obce strony i sztuczki', () => {
    for (const bad of [
      '//evil.com',
      '/\\evil.com',
      '/\\/evil.com',
      'https://evil.com',
      '/%09/evil.com'.replace('%09', '\t'),
      ' /x',
      '',
      null,
      undefined,
    ]) {
      expect(safeNextPath(bad as string | null)).toBeNull()
    }
  })
})
