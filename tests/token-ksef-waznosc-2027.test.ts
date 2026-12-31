import { describe, expect, it } from 'vitest'
import { LEGACY_TOKEN_VALID_UNTIL, legacyTokenValidUntil } from '@/lib/ksef/client-connect'

describe('ważność tokena KSeF ze starego endpointu (Dz.U. 2026 poz. 1771)', () => {
  it('wytworzony przed 1.01.2027 – do 30.11.2027', () => {
    expect(legacyTokenValidUntil(new Date('2026-12-31T22:59:59Z'))).toBe(LEGACY_TOKEN_VALID_UNTIL)
  })
  it('wytworzony od 1.01.2027 – 90 dni', () => {
    expect(legacyTokenValidUntil(new Date('2027-01-10T10:00:00Z'))).toBe('2027-04-10T10:00:00.000Z')
  })
})
