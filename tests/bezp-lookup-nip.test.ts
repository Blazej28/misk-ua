import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'

/** /api/company/lookup-nip: sesja sprawdzana w bazie (unieważniony token nie działa) i limit zapytań do GUS (audyt 16.12, INF-03). */
let user: { id: string } | null = null
let limited = false
const fetchSpy = vi.fn()
vi.mock('@/lib/session', () => ({ getSessionUser: async () => user }))
vi.mock('@/lib/security/ip-rate-limit', () => ({ keyRateLimited: async () => limited }))
vi.stubGlobal('fetch', fetchSpy)

const req = () => new NextRequest(new URL('https://x/api/company/lookup-nip?nip=5260250995'))

describe('GET /api/company/lookup-nip', () => {
  it('bez ważnej sesji (np. po wylogowaniu): 401 i brak zapytania do GUS', async () => {
    const { GET } = await import('@/app/api/company/lookup-nip/route')
    expect((await GET(req())).status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('po limicie: 429 i brak zapytania do GUS', async () => {
    user = { id: 'u1' }
    limited = true
    const { GET } = await import('@/app/api/company/lookup-nip/route')
    expect((await GET(req())).status).toBe(429)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
