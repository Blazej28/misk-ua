import { describe, expect, it } from 'vitest'
import { OFFER_PATH, offerExpired, suggestedCompany } from '@/lib/invoicing/writer-offers-core'
import { isPublicApi } from '@/lib/auth/api-access'

describe('Zostań protokolantem firmy', () => {
  const firms = [
    { id: 'a', nip: '123-456-78-90' },
    { id: 'b', nip: '9876543210' },
  ]

  it('podpowiada firmę po NIP-ie z prośby (bez kresek)', () => {
    expect(suggestedCompany(firms, '1234567890')).toBe('a')
    expect(suggestedCompany(firms, '987 654 32 10')).toBe('b')
  })

  it('bez NIP-u wybiera jedyną firmę, przy kilku – nic', () => {
    expect(suggestedCompany(firms, null)).toBeNull()
    expect(suggestedCompany([firms[1]], null)).toBe('b')
    expect(suggestedCompany(firms, '1111111111')).toBeNull()
  })

  it('link wygasa po dacie expires_at', () => {
    const now = Date.parse('2026-12-10T12:00:00Z')
    expect(offerExpired({ expires_at: '2026-12-10T11:59:59Z' }, now)).toBe(true)
    expect(offerExpired({ expires_at: '2027-01-09T12:00:00Z' }, now)).toBe(false)
  })

  it('podgląd prośby jest publiczny tylko dla GET, przyjęcie wymaga logowania', () => {
    const path = `/api${OFFER_PATH}abcdefghijklmnopqrstuvwxyz012345`
    expect(isPublicApi('GET', path)).toBe(true)
    expect(isPublicApi('POST', path)).toBe(false)
    expect(isPublicApi('GET', '/api/invoicing/writer-offers')).toBe(false)
  })
})

describe('Zostań protokolantem firmy – REGON / IČO', () => {
  it('dopasowuje firmę też po REGON-ie (SK: IČO)', () => {
    expect(
      suggestedCompany(
        [
          { id: 'x', nip: '2020123456', regon: '12345678' },
          { id: 'y', nip: null },
        ],
        '12 345 678',
      ),
    ).toBe('x')
  })
})
