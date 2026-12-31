import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { NextRequest } from 'next/server'

/**
 * Audyt A-03 (17.12.2026): Przegląd form opodatkowania czyta przychody/koszty z księgi i zapisuje rekomendacje.
 * Lista „wszyscy klienci”, „Sprawdź wszystkich klientów” i narzędzie MiSKi muszą pomijać firmy, w których księgowa
 * nie ma uprawnienia „Podatki, rozliczenia i JPK” (finance) – tak jak historia jednej firmy.
 */

const user = { id: 'acc', name: 'Księgowa', email: 'k@x.pl', role: 'accountant' }
// firma B: właściciel odebrał księgowej uprawnienie finance
const denied = new Set(['B'])
const accessCalls: { id: string; opts: Record<string, unknown> }[] = []
const reviewed: string[] = []
let listedIds: string[] = []
let companiesIds: string[] = []

vi.mock('@/lib/auth/company-access', () => ({
  requireAccountantPanel: async () => ({ user, scope: ['A', 'B'] }),
  accountantCompanyIds: async () => ['A', 'B'],
  canAccessCompany: async (_u: unknown, id: string, opts: Record<string, unknown>) => {
    accessCalls.push({ id, opts })
    return !(denied.has(id) && opts.permission === 'finance')
  },
  requireCompanyAccess: async () => ({ access: { user, isSuperAdmin: false, role: 'accountant', permissions: [] } }),
  jsonError: (status: number, error: string) => Response.json({ error }, { status }),
}))
vi.mock('@/lib/security/ip-rate-limit', () => ({ keyRateLimited: async () => false }))
vi.mock('@/lib/tax-form-review/server', () => ({
  ReviewsNotReady: class extends Error {},
  listReviews: async (ids: string[]) => {
    listedIds = ids
    return { rows: [], ready: true }
  },
  runAndSaveReview: async ({ companyId }: { companyId: string }) => {
    reviewed.push(companyId)
    return { draft: { verdict: 'bez_zmian' } }
  },
  setReviewStatus: async () => null,
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {}
      const chain = () => q
      q.select = chain
      q.is = chain
      q.order = chain
      q.in = (_k: string, v: string[]) => {
        companiesIds = v
        return q
      }
      q.then = (res: (v: unknown) => void) => res({ data: companiesIds.map(id => ({ id, name: id })), error: null })
      return q
    },
  }),
}))

beforeEach(() => {
  accessCalls.length = 0
  reviewed.length = 0
  listedIds = []
  companiesIds = []
})

describe('A-03: przegląd form opodatkowania wymaga uprawnienia finance w każdej firmie', () => {
  it('„Sprawdź wszystkich klientów” nie liczy i nie zapisuje firmy bez finance', async () => {
    const { POST } = await import('@/app/api/tax-form-review/wszyscy/route')
    const res = await POST()
    expect(res.status).toBe(200)
    expect(reviewed).toEqual(['A'])
    expect(((await res.json()) as { total: number }).total).toBe(1)
    expect(accessCalls.find(c => c.id === 'B')?.opts).toMatchObject({ permission: 'finance', write: true })
  })

  it('lista wszystkich klientów (GET bez companyId) nie pokazuje firmy bez finance', async () => {
    const { GET } = await import('@/app/api/tax-form-review/route')
    const res = await GET(new NextRequest(new URL('/api/tax-form-review', 'https://x')))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { companies: { id: string }[] }
    expect(body.companies.map(c => c.id)).toEqual(['A'])
    expect(listedIds).toEqual(['A'])
  })

  it('MiSKa dostaje narzędzie forma_opodatkowania tylko z uprawnieniem finance (z zapisem) w tej firmie', () => {
    const src = readFileSync('app/api/si-msk/chat/route.ts', 'utf8')
    expect(src).toMatch(/canAccessCompany\(access\.user, companyId, \{ permission: 'finance', write: true \}\)/)
    const gate = src.slice(src.indexOf('forma_opodatkowania:') - 200, src.indexOf('forma_opodatkowania:'))
    expect(gate).toMatch(/taxFormReview\s*\n?\s*\?/)
  })
})
