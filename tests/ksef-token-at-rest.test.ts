import { beforeAll, describe, expect, it } from 'vitest'
import { openKsefToken, openKsefTokens, sealKsefToken, sealKsefTokens } from '@/lib/ksef/token-at-rest'

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-1234567890'
})

describe('tokeny KSeF w bazie tylko zaszyfrowane', () => {
  it('szyfruje i odszyfrowuje', () => {
    const sealed = sealKsefToken('eyJhbGciOi.payload.sig')!
    expect(sealed.startsWith('kt1.')).toBe(true)
    // jawny token nie może się pojawić w szyfrogramie; 3 znaki „eyJ” mogły wypaść losowo w base64url (fałszywy alarm)
    expect(sealed).not.toContain('eyJhbGciOi')
    expect(sealed).not.toContain('payload')
    expect(openKsefToken(sealed)).toBe('eyJhbGciOi.payload.sig')
  })
  it('stary jawny wiersz czyta bez zmian, pusty zostaje pusty, nie szyfruje 2×', () => {
    expect(openKsefToken('eyJold')).toBe('eyJold')
    expect(sealKsefToken(null)).toBeNull()
    const s = sealKsefToken('x')!
    expect(sealKsefToken(s)).toBe(s)
  })
  it('uszkodzony szyfrogram → null (wtedy nowe logowanie do KSeF)', () => {
    expect(openKsefToken('kt1.AAAA')).toBeNull()
  })
  it('wiersz i zmiana do zapisu', () => {
    const patch = sealKsefTokens({ access_token: 'a', refresh_token: 'r', token_valid_until: 'x' })
    expect(patch.token_valid_until).toBe('x')
    expect(patch.access_token).not.toBe('a')
    expect(openKsefTokens(patch)).toMatchObject({ access_token: 'a', refresh_token: 'r' })
    expect(
      sealKsefTokens({ access_token: null, last_error: null } as { access_token: null; last_error: null }),
    ).toEqual({ access_token: null, last_error: null })
  })
})
