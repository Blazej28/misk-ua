import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * /api/company-by-nip (GUS, CEIDG, Biała lista): token po wylogowaniu albo zmianie hasła nie daje już zapytań
 * bez limitu – sesja sprawdzana w bazie (getSessionUser), zalogowani mają własny limit na osobę. Audyt 16.12, INF-03.
 */
let user: { id: string } | null = null
const ipLimit = vi.fn(async () => true)
const keyLimit = vi.fn(async () => true)
const lookup = vi.fn(async () => ({ ok: true, data: {} }))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => user }))
vi.mock('@/lib/security/ip-rate-limit', () => ({ ipRateLimited: ipLimit, keyRateLimited: keyLimit }))
vi.mock('@/lib/registry/company-lookup', () => ({ lookupCompanyByNip: lookup }))

const req = () =>
  new NextRequest(new URL('https://x/api/company-by-nip?nip=5260250995'), {
    headers: { cookie: 'misk_session=podpisany-ale-uniewazniony' },
  })

beforeEach(() => vi.clearAllMocks())

describe('GET /api/company-by-nip', () => {
  it('unieważniona sesja = limit jak bez logowania (IP), po limicie 429 bez zapytania do rejestrów', async () => {
    user = null
    const { GET } = await import('@/app/api/company-by-nip/route')
    expect((await GET(req())).status).toBe(429)
    expect(ipLimit).toHaveBeenCalled()
    expect(lookup).not.toHaveBeenCalled()
  })
  it('zalogowany: limit na osobę', async () => {
    user = { id: 'u1' }
    const { GET } = await import('@/app/api/company-by-nip/route')
    expect((await GET(req())).status).toBe(429)
    expect(keyLimit).toHaveBeenCalledWith('company-by-nip-user', 'u1', 300, 3_600_000)
    expect(lookup).not.toHaveBeenCalled()
  })
})
