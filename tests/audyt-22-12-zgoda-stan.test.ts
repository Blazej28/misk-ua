/** Audyt 360° z 22.12.2026, S03 (R10): awaria odczytu zgody to stan „unknown”, a nie „zaakceptowano”. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { consentFrom, consentRetryMs } from '@/lib/privacy/consent-state'

let row: { accepted_at: string } | null = null
let error: { message: string } | null = null
let role = 'client'

vi.mock('@/lib/auth/company-access', () => ({ requireUser: async () => ({ user: { id: 'u1', role } }) }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: error ? null : row, error }) }
      return q
    },
  }),
}))

const read = async () => {
  const { GET } = await import('@/app/api/privacy-consent/route')
  return (await GET()).json()
}

beforeEach(() => {
  row = null
  error = null
  role = 'client'
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('S03: stan zgody na politykę prywatności', () => {
  it('zaakceptowana / niezaakceptowana / superadmin', async () => {
    expect(await read()).toMatchObject({ success: true, status: 'not_accepted', accepted: false })
    row = { accepted_at: '2026-12-22T12:00:00Z' }
    expect(await read()).toMatchObject({
      success: true,
      status: 'accepted',
      accepted: true,
      acceptedAt: row.accepted_at,
    })
    row = null
    role = 'super_admin'
    expect(await read()).toMatchObject({ status: 'accepted', accepted: true })
  })

  it('R10: awaria bazy → unknown, accepted nie jest true', async () => {
    error = { message: 'timeout' }
    expect(await read()).toMatchObject({ success: false, status: 'unknown', accepted: null })
  })

  it('okno: nieznany stan nie otwiera okna, tylko ponawia sprawdzenie', () => {
    expect(consentFrom({ status: 'not_accepted', version: 'v' })).toBe('not_accepted')
    expect(consentFrom({ status: 'accepted', version: 'v' })).toBe('accepted')
    for (const bad of [null, undefined, {}, { status: 'unknown' }, { status: 'x' }, 'tekst'])
      expect(consentFrom(bad)).toBe('unknown')
    expect(consentRetryMs(0)).toBe(5_000)
    expect(consentRetryMs(1)).toBeGreaterThan(consentRetryMs(0))
    expect(consentRetryMs(50)).toBe(300_000)
  })
})
