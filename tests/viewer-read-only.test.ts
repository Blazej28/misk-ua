import { beforeEach, describe, expect, it, vi } from 'vitest'

/** „Tylko podgląd” nie zmienia danych (MISK-SEC-101): blokada wg metody żądania, we wszystkich trasach ze strażnikiem. */
const state = { method: 'GET', role: 'viewer', permissions: null as string[] | null }

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-misk-method': state.method }),
  cookies: async () => ({ get: () => undefined, getAll: () => [] }),
}))
vi.mock('@/lib/session', () => ({
  getSession: async () => null,
  getSessionUser: async () => ({ id: 'u1', role: 'client', name: 'T', email: 't@example.com' }),
}))
vi.mock('@/lib/supabase/server', () => {
  const rows = () => [
    { company_id: 'c1', role: state.role, permissions: state.permissions, companies: { deleted_at: null } },
  ]
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'is', 'in', 'order', 'limit', 'range', 'gt']) q[m] = () => q
  q.maybeSingle = async () => ({ data: { company_id: 'c1', disabled_modules: [] }, error: null })
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok)
  return { createServiceRoleClient: () => ({ from: () => q }) }
})

import { NextRequest } from 'next/server'
import { companyIdsForUser, requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { proxy } from '@/proxy'
import { METHOD_HEADER } from '@/lib/auth/write-request'

describe('rola „Tylko podgląd”', () => {
  beforeEach(() => Object.assign(state, { method: 'GET', role: 'viewer', permissions: null }))

  it('ogląda, ale nie zapisuje', async () => {
    expect((await requireCompanyAccess('c1', { view: 'documents' })).error).toBeUndefined()
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      state.method = method
      expect((await requireCompanyAccess('c1')).error?.status).toBe(403)
      expect((await requireRowCompanyAccess('jpk_files', 'x')).error?.status).toBe(403)
      expect(await companyIdsForUser({ id: 'u1', role: 'client' } as never)).toEqual([])
    }
  })

  it('trasa z `write: false` (własne sprawy, sam odczyt) przepuszcza', async () => {
    state.method = 'POST'
    expect((await requireCompanyAccess('c1', { write: false })).error).toBeUndefined()
  })

  it('właściciel zapisuje', async () => {
    Object.assign(state, { method: 'DELETE', role: 'company_owner' })
    expect((await requireCompanyAccess('c1')).error).toBeUndefined()
    expect(await companyIdsForUser({ id: 'u1', role: 'client' } as never)).toEqual(['c1'])
  })

  it('proxy zawsze nadpisuje nagłówek metody', async () => {
    const res = await proxy(
      new NextRequest('http://localhost/api/auth/login', { method: 'POST', headers: { [METHOD_HEADER]: 'GET' } }),
    )
    expect(res.headers.get(`x-middleware-request-${METHOD_HEADER}`)).toBe('POST')
  })
})
