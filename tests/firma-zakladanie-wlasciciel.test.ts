import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * TEN1-COMP: POST /api/companies wpisywał rolę 'owner', której nie ma w CHECK company_users – wpis właściciela
 * się nie zapisywał, błąd był pomijany i zostawała firma bez nikogo. Teraz rola to company_owner, a przy błędzie
 * firma trafia do „Usunięte firmy” i użytkownik dostaje błąd.
 */
type Row = Record<string, unknown>
const inserts: { table: string; row: Row }[] = []
const updates: { table: string; row: Row }[] = []
const ROLES = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']
let superAdmin = false

vi.mock('@/lib/auth/company-access', () => ({
  requireSelf: async () => ({ user: { id: 'u1', role: superAdmin ? 'super_admin' : 'user' } }),
  strongestMembership: () => null,
}))
vi.mock('@/lib/join-request', () => ({
  findCompanyByNip: async () => null,
  reportNipAttempt: async () => {},
  requestMeta: () => ({}),
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      let pending: Row | null = null
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        insert: (row: Row) => {
          inserts.push({ table, row })
          pending = row
          return q
        },
        update: (row: Row) => (updates.push({ table, row }), q),
        select: () => q,
        eq: () => q,
        single: async () => ({ data: pending, error: null }),
        then: (res: (v: unknown) => void) => {
          // jak CHECK w bazie: nieznana rola = błąd
          if (table === 'company_users' && pending && !ROLES.includes(String(pending.role)))
            return res({ data: null, error: { message: 'violates check constraint "company_users_role_check"' } })
          res({ data: null, error: null })
        },
      })
      return q
    },
  }),
}))

const post = async (body: Row) => {
  const { POST } = await import('@/app/api/companies/route')
  return POST(new NextRequest('https://x/api/companies', { method: 'POST', body: JSON.stringify(body) }))
}

beforeEach(() => {
  inserts.length = 0
  updates.length = 0
  superAdmin = false
})

describe('zakładanie firmy – właściciel', () => {
  it('zwykły użytkownik zostaje company_owner (rola z bazy), bez odkładania firmy', async () => {
    const res = await post({ name: 'Nowa', nip: '5260250996', userId: 'u1', role: 'accountant' })
    expect(res.status).toBe(200)
    expect(inserts.find(i => i.table === 'company_users')?.row.role).toBe('company_owner')
    expect(updates.find(u => u.table === 'companies')).toBeUndefined()
  })

  it('superadmin z nieznaną rolą też dostaje company_owner', async () => {
    superAdmin = true
    await post({ name: 'Nowa', nip: '5260250996', userId: 'u1', role: 'owner' })
    expect(inserts.find(i => i.table === 'company_users')?.row.role).toBe('company_owner')
  })
})
