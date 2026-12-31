import { describe, it, expect, vi, beforeEach } from 'vitest'

// Prosta atrapa company_users: select … eq … limit oraz insert
let rows: { company_id: string; user_id: string; role: string }[] = []
const inserted: unknown[] = []
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: Record<string, string> = {}
      const q = {
        select: () => q,
        eq: (col: string, val: string) => {
          filters[col] = val
          return q
        },
        limit: async () => ({
          data: rows.filter(r => Object.entries(filters).every(([k, v]) => (r as Record<string, string>)[k] === v)),
        }),
        insert: async (row: { company_id: string; user_id: string; role: string }) => {
          inserted.push(row)
          rows.push(row)
          return { error: null }
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => null }))
// Historia dostępów ma osobną tabelę – tu liczymy tylko wiersze company_users
vi.mock('@/lib/access-history', () => ({ logAccessEvent: async () => undefined, personOf: async () => ({}) }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => false,
  sendEmail: async () => ({}),
  textToHtml: (t: string) => t,
}))

const access = (role: string) => ({
  user: { id: 'u1', email: 'ja@firma.pl', name: 'Ja', role: 'client' },
  company: { id: 'c1', name: 'Firma', nip: null },
  membership: { id: 'm1', role, permissions: null },
  isSuperAdmin: false,
  canManage: true,
})

describe('Zostań księgową tej firmy', () => {
  beforeEach(() => {
    rows = [{ company_id: 'c1', user_id: 'u1', role: 'company_owner' }]
    inserted.length = 0
  })

  it('Właściciel dostaje dodatkowo rolę Księgowa (rola właściciela zostaje)', async () => {
    const { addSelfAsAccountant } = await import('@/lib/team-server')
    const r = await addSelfAsAccountant(access('company_owner') as never)
    expect(r).toEqual({ success: true, already: false })
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({ company_id: 'c1', user_id: 'u1', role: 'accountant' })
    expect(rows.map(x => x.role).sort()).toEqual(['accountant', 'company_owner'])
  })

  it('drugi raz nic nie dubluje', async () => {
    const { addSelfAsAccountant } = await import('@/lib/team-server')
    await addSelfAsAccountant(access('company_owner') as never)
    const r = await addSelfAsAccountant(access('company_owner') as never)
    expect(r).toEqual({ success: true, already: true })
    expect(inserted).toHaveLength(1)
  })

  it('tylko Właściciel albo Administrator', async () => {
    const { addSelfAsAccountant } = await import('@/lib/team-server')
    const r = await addSelfAsAccountant(access('invoicer') as never)
    expect(r.success).toBe(false)
    expect(inserted).toHaveLength(0)
  })
})

describe('jedna pozycja firmy przy dwóch rolach', () => {
  it('najmocniejsza rola wygrywa (Właściciel przed Księgową)', async () => {
    const { strongestMembership } = await import('@/lib/auth/company-access')
    expect(strongestMembership([{ role: 'accountant' }, { role: 'company_owner' }])?.role).toBe('company_owner')
  })
})

describe('superadmin bez własnego wiersza w firmie', () => {
  it('też może zostać księgową firmy', async () => {
    rows = []
    inserted.length = 0
    const { addSelfAsAccountant } = await import('@/lib/team-server')
    const r = await addSelfAsAccountant({ ...access('company_owner'), membership: null, isSuperAdmin: true } as never)
    expect(r).toEqual({ success: true, already: false })
    expect(inserted[0]).toMatchObject({ role: 'accountant' })
  })
})
