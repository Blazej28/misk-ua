import { describe, expect, it } from 'vitest'
import { SHARE_LINK_DAYS, shareLinkExpired, shareLinkExpiry } from '@/lib/invoicing/share-link'

// każdy publiczny link do faktury ma termin, niezależnie od statusu płatności
const now = new Date('2026-12-16T12:00:00Z')

describe('termin publicznego linku do faktury', () => {
  it('nieopłacona faktura po terminie – link wygasł', () => {
    expect(shareLinkExpired({ share_token_expires_at: '2026-11-01T00:00:00Z', payment_status: 'unpaid' }, now)).toBe(
      true,
    )
    expect(shareLinkExpired({ share_token_expires_at: '2026-11-01T00:00:00Z', payment_status: 'partial' }, now)).toBe(
      true,
    )
  })
  it('link bez zapisanego terminu liczy 180 dni od wystawienia; bez daty – wygasły', () => {
    expect(shareLinkExpired({ issue_date: '2026-10-01', payment_status: 'unpaid' }, now)).toBe(false)
    expect(shareLinkExpired({ issue_date: '2026-01-10', payment_status: 'unpaid' }, now)).toBe(true)
    expect(shareLinkExpired({}, now)).toBe(true)
  })
  it('nowy albo przedłużony link: 180 dni od wystawienia, ale nie krócej niż 180 dni od dziś', () => {
    expect(SHARE_LINK_DAYS).toBe(180)
    expect(shareLinkExpiry('2026-12-20', now)).toBe('2027-06-18T00:00:00.000Z')
    expect(shareLinkExpiry('2025-01-01', now)).toBe('2027-06-14T12:00:00.000Z')
    expect(shareLinkExpiry(null, now)).toBe('2027-06-14T12:00:00.000Z')
    expect(shareLinkExpired({ share_token_expires_at: shareLinkExpiry('2026-12-16', now) }, now)).toBe(false)
  })
})
