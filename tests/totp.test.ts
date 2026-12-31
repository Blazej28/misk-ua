import { describe, expect, it } from 'vitest'
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  otpauthUrl,
  totpAt,
  verifyTotp,
} from '@/lib/auth/totp'

// Wektor z RFC 6238 (SHA1, sekret „12345678901234567890”), 6 ostatnich cyfr
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'))

describe('totp', () => {
  it('base32 w obie strony', () => {
    const b = Buffer.from('MiSK 2FA test')
    expect(base32Decode(base32Encode(b)).toString()).toBe('MiSK 2FA test')
  })

  it('kody zgodne z RFC 6238', () => {
    expect(totpAt(RFC_SECRET, Math.floor(59 / 30))).toBe('287082')
    expect(totpAt(RFC_SECRET, Math.floor(1111111109 / 30))).toBe('081804')
    expect(totpAt(RFC_SECRET, Math.floor(1234567890 / 30))).toBe('005924')
  })

  it('weryfikacja z tolerancją ±1 krok i bez ponownego użycia', () => {
    const s = generateTotpSecret()
    const now = 1_800_000_000_000
    const step = Math.floor(now / 30000)
    expect(verifyTotp(s, totpAt(s, step), { now })).toBe(step)
    expect(verifyTotp(s, totpAt(s, step - 1), { now })).toBe(step - 1)
    expect(verifyTotp(s, totpAt(s, step - 3), { now })).toBeNull()
    expect(verifyTotp(s, totpAt(s, step), { now, lastStep: step })).toBeNull()
    expect(verifyTotp(s, 'abcdef', { now })).toBeNull()
  })

  it('kody zapasowe', () => {
    const codes = generateRecoveryCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    expect(looksLikeRecoveryCode(codes[0])).toBe(true)
    expect(looksLikeRecoveryCode('123456')).toBe(false)
    expect(hashRecoveryCode(codes[0].toUpperCase().replace('-', ' '))).toBe(hashRecoveryCode(codes[0]))
  })

  it('adres otpauth', () => {
    expect(otpauthUrl('ABC', 'a@b.pl')).toContain('otpauth://totp/MiSK%3Aa%40b.pl?secret=ABC&issuer=MiSK')
  })
})
