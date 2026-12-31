import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Audyt runda 5 – testy mutacyjne: strażniki API własnych ról nie miały testów (mutanty M17, M18, M19
 * przeżywały). Te testy pilnują, że:
 * - własne role tworzy tylko Właściciel / Administrator (nie Fakturzysta, nie Księgowa),
 * - rolę z bazą „Administrator” tworzy tylko Właściciel,
 * - zmiana własnej roli nigdy nie zmienia Właściciela firmy.
 */
type Access = {
  user: { id: string; name: string }
  company: { id: string; name: string; nip: null }
  membership: { id: string; role: string; permissions: string[] | null } | null
  isSuperAdmin: boolean
  canManage: boolean
  chiefOnly: boolean
}
let access: Access
const inserted: unknown[] = []
const neqCalls: [string, unknown][] = []

const asRole = (role: string): Access => ({
  user: { id: 'u-' + role, name: role },
  company: { id: 'A', name: 'Firma A', nip: null },
  membership: { id: 'm-' + role, role, permissions: null },
  isSuperAdmin: false,
  canManage: role === 'company_owner' || role === 'company_admin',
  chiefOnly: false,
})

vi.mock('@/lib/team-server', () => ({
  getTeamAccess: async () => ({ access, error: null }),
  forbidden: (msg = 'forbidden') => Response.json({ success: false, error: msg }, { status: 403 }),
}))
vi.mock('@/lib/access-history', () => ({ logAccessEvent: vi.fn(), personOf: vi.fn(async () => null) }))

function chain(result: unknown) {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'in', 'update', 'delete', 'single', 'maybeSingle']) c[m] = () => c
  c.neq = (k: string, v: unknown) => (neqCalls.push([k, v]), c)
  c.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
  return c
}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => {
      const c = chain(
        t === 'company_users'
          ? { data: [{ id: 'm1', user_id: 'x', role: 'invoicer', permissions: [] }], error: null }
          : { data: { id: 'r1' }, error: null },
      )
      c.insert = (row: unknown) => (inserted.push(row), chain({ data: { id: 'r1' }, error: null }))
      return c
    },
  }),
}))

import { POST } from '@/app/api/team/roles/route'
import { applyCustomRole } from '@/lib/team-roles-server'

const post = (body: Record<string, unknown>) =>
  POST(
    new NextRequest('http://localhost/api/team/roles', {
      method: 'POST',
      body: JSON.stringify({ companyId: 'A', name: 'Brygadzista', base_role: 'invoicer', access: [], ...body }),
    }),
  )

beforeEach(() => {
  inserted.length = 0
  neqCalls.length = 0
})

describe('API własnych ról – kto może', () => {
  it('Fakturzysta i Księgowa nie tworzą własnych ról (M18)', async () => {
    for (const role of ['invoicer', 'accountant', 'hr', 'viewer', 'employee']) {
      access = asRole(role)
      const r = await post({})
      expect(r.status, role).toBe(403)
    }
    expect(inserted).toHaveLength(0)
  })

  it('Administrator tworzy zwykłą rolę, ale nie rolę z bazą „Administrator” (M17)', async () => {
    access = asRole('company_admin')
    expect((await post({})).status).toBe(200)
    expect((await post({ name: 'Zastępca', base_role: 'company_admin' })).status).toBe(403)
    expect(inserted).toHaveLength(1)
  })

  it('Właściciel tworzy rolę z bazą „Administrator”', async () => {
    access = asRole('company_owner')
    expect((await post({ name: 'Zastępca', base_role: 'company_admin' })).status).toBe(200)
  })
})

describe('zmiana własnej roli nie rusza Właściciela (M19)', () => {
  it('applyCustomRole wyklucza company_owner w zapytaniu', async () => {
    await applyCustomRole('A', { id: 'r1', name: 'X', description: null, base_role: 'viewer', access: [] })
    expect(neqCalls).toContainEqual(['role', 'company_owner'])
  })
})
