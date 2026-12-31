import { describe, expect, it, vi } from 'vitest'
import { officeLinks } from '@/lib/service-panel/core'

const r = (user_id: string, company_id: string, role: string) => ({ user_id, company_id, role })

describe('klient dodany przez „Klienci → Dodaj firmę” to klient, nie drugie biuro', () => {
  it('biuro + klient z linku + dwóch klientów dodanych ręcznie: jedno biuro, trzech klientów', () => {
    const links = officeLinks([
      r('szefowa', 'biuro', 'company_owner'),
      r('szefowa', 'z-linku', 'accountant'),
      ...['reczny-1', 'reczny-2'].flatMap(c => [r('szefowa', c, 'company_owner'), r('szefowa', c, 'accountant')]),
    ])
    expect(Object.fromEntries(links)).toEqual({ 'z-linku': ['biuro'], 'reczny-1': ['biuro'], 'reczny-2': ['biuro'] })
  })

  it('biuro, które samo sobie prowadzi księgi, dalej jest biurem', () => {
    const links = officeLinks([
      r('szefowa', 'biuro', 'company_owner'),
      r('szefowa', 'biuro', 'accountant'),
      r('szefowa', 'klient', 'accountant'),
    ])
    expect(Object.fromEntries(links)).toEqual({ klient: ['biuro'] })
  })

  it('przedsiębiorca z kilkoma własnymi firmami, w których jest też Księgową, nie jest biurem', () => {
    const own = ['a', 'b', 'c'].flatMap(c => [r('wlasciciel', c, 'company_owner'), r('wlasciciel', c, 'accountant')])
    expect(officeLinks(own).size).toBe(0)
  })

  it('klient bez właściciela, w którym szefowa jest tylko Księgową, ma jedno biuro', () => {
    const links = officeLinks([r('szefowa', 'biuro', 'company_owner'), r('szefowa', 'klient', 'accountant')])
    expect(Object.fromEntries(links)).toEqual({ klient: ['biuro'] })
  })
})

const h = vi.hoisted(() => ({ insert: [] as { table: string; row: Record<string, unknown> }[], accountant: true }))
vi.mock('next/server', async o => ({ ...(await o<typeof import('next/server')>()), after: () => undefined }))
vi.mock('@/lib/auth/company-access', () => ({
  requireSelf: async () => ({
    user: { id: 'szefowa', name: 'Anna', email: 'a@example.test', role: 'accountant_admin' },
  }),
  requireAccountantPanel: async () =>
    h.accountant
      ? { user: {}, scope: [] }
      : { error: Response.json({ error: 'Tylko dla księgowych' }, { status: 403 }) },
  strongestMembership: () => null,
}))
vi.mock('@/lib/join-request', () => ({ findCompanyByNip: async () => null }))
vi.mock('@/lib/access-history', () => ({ logAccessEvent: async () => undefined }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        h.insert.push({ table, row })
        const res = { data: row, error: null }
        return { select: () => ({ single: async () => res }), then: (ok: (v: unknown) => unknown) => ok(res) }
      },
    }),
  }),
}))

describe('POST /api/company: kto kim jest w nowej firmie', () => {
  const add = async (extra: Record<string, unknown>) => {
    h.insert = []
    const { POST } = await import('@/app/api/company/route')
    const { NextRequest } = await import('next/server')
    const body = { name: 'Piekarnia', nip: '5252248484', userId: 'szefowa', role: 'company_owner', ...extra }
    const res = await POST(new NextRequest('http://x/api/company', { method: 'POST', body: JSON.stringify(body) }))
    return { status: res.status, roles: h.insert.filter(i => i.table === 'company_users').map(i => i.row.role) }
  }

  it('klient dodany przez księgową: tylko Księgowa, bez Właściciela', async () => {
    h.accountant = true
    expect(await add({ asClient: true })).toEqual({ status: 200, roles: ['accountant'] })
  })
  it('własna firma: Właściciel, a na życzenie także Księgowa', async () => {
    expect(await add({})).toEqual({ status: 200, roles: ['company_owner'] })
    expect(await add({ alsoAccountant: true })).toEqual({ status: 200, roles: ['company_owner', 'accountant'] })
  })
  it('kto nie jest księgową, nie doda klienta, a księgowa nie doda go komuś innemu', async () => {
    h.accountant = false
    expect(await add({ asClient: true })).toEqual({ status: 403, roles: [] })
    h.accountant = true
    expect(await add({ asClient: true, userId: 'ktos-inny' })).toEqual({ status: 403, roles: [] })
  })
})
