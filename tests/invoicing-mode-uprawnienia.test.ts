import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/** Audyt SEC-23: sposób fakturowania i pobieranie z KSeF zmienia tylko osoba, która może teraz zapisywać w tej firmie. */
type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
const updates: { table: string; row: Row }[] = []
let user = { id: 'acc', role: 'accountant', email: 'a@t', name: 'A' }
let confirmed = false

vi.mock('@/lib/session', () => ({
  getSession: async () => null,
  getSessionUser: async () => user,
  getRequestUser: async () => user,
}))
vi.mock('@/lib/auth/superadmin-audit', () => ({
  noteSuperAdminCompanyAccess: async () => undefined,
  superAdminEntryConfirmed: async () => confirmed,
  SUPERADMIN_CONFIRM_TEXT: 'Potwierdź wejście',
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = []
      const q = {
        select: () => q,
        update: (row: Row) => (updates.push({ table, row }), q),
        eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q),
        in: (k: string, v: unknown[]) => (filters.push(r => v.includes(r[k])), q),
        is: () => q,
        not: () => q,
        limit: () => q,
        then: (res: (v: unknown) => void) =>
          res({ data: (db[table] ?? []).filter(r => filters.every(f => f(r))), error: null }),
      }
      return q
    },
  }),
}))

const member = (user_id: string, company_id: string, role: string, permissions: string[] | null = null) => ({
  user_id,
  company_id,
  role,
  permissions,
})

async function patch(body: Row) {
  vi.resetModules() // lista zawieszonych biur jest zapamiętana na 30 s
  const { PATCH } = await import('@/app/api/companies/[id]/invoicing-mode/route')
  const req = new NextRequest('http://x/api', { method: 'PATCH', body: JSON.stringify(body) })
  return (await PATCH(req, { params: Promise.resolve({ id: 'klient' }) })).status
}

beforeEach(() => {
  user = { id: 'acc', role: 'accountant', email: 'a@t', name: 'A' }
  confirmed = false
  updates.length = 0
  db.company_users = [member('acc', 'biuro', 'company_owner'), member('acc', 'klient', 'accountant')]
  db.office_commission_offices = []
})

describe('PATCH /api/companies/[id]/invoicing-mode', () => {
  it('księgowa z domyślnymi uprawnieniami zmienia ustawienia', async () => {
    expect(await patch({ invoicing_mode: 'in_app', auto_sync_enabled: false })).toBe(200)
    expect(updates.map(u => u.table)).toEqual(['companies', 'ksef_integrations'])
  })

  it('zawieszone biuro → 403, nic się nie zapisuje', async () => {
    db.office_commission_offices = [{ company_id: 'biuro' }]
    expect(await patch({ invoicing_mode: 'in_app' })).toBe(403)
    expect(updates).toEqual([])
  })

  it('księgowa bez uprawnienia KSeF → 403', async () => {
    db.company_users[1].permissions = ['invoices', 'documents']
    expect(await patch({ auto_sync_enabled: false })).toBe(403)
    expect(await patch({ invoicing_mode: 'external' })).toBe(403)
    expect(updates).toEqual([])
  })

  it('bez uprawnienia Faktury nie zmieni sposobu fakturowania, ale zmieni pobieranie z KSeF', async () => {
    db.company_users[1].permissions = ['ksef']
    expect(await patch({ invoicing_mode: 'in_app' })).toBe(403)
    expect(await patch({ auto_sync_enabled: true })).toBe(200)
  })

  it('Fakturzysta ma KSeF, ale ustawień nadal nie zmienia', async () => {
    db.company_users = [member('acc', 'klient', 'invoicer')]
    expect(await patch({ auto_sync_enabled: false })).toBe(403)
  })

  it('superadmin dopiero po potwierdzeniu wejścia', async () => {
    user = { id: 'root', role: 'super_admin', email: 'r@t', name: 'R' }
    expect(await patch({ invoicing_mode: 'in_app' })).toBe(403)
    confirmed = true
    expect(await patch({ invoicing_mode: 'in_app' })).toBe(200)
  })
})
