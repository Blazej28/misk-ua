import { describe, it, expect, vi, beforeEach } from 'vitest'

// Podgląd superadmina „jako użytkownik X”: ciasteczko, blokada zapisu i liczenie dostępu jak u tej osoby
const rowsDb: { user_id: string; company_id: string; role: string; permissions: string[] | null }[] = [
  { user_id: 'hr1', company_id: 'A', role: 'hr', permissions: null },
  { user_id: 'prac', company_id: 'A', role: 'employee', permissions: null },
  { user_id: 'owner', company_id: 'A', role: 'company_owner', permissions: null },
]
let sessionUser: { id: string; role: string; email: string; name: string } | null = null
let previewTarget: { companyId: string; userId: string } | null = null

vi.mock('@/lib/session', () => ({ getSessionUser: async () => sessionUser }))
vi.mock('@/lib/auth/preview-as-server', () => ({
  readPreviewTarget: async () => previewTarget,
  loadPreviewUser: async (id: string) => ({ id, role: 'client', email: `${id}@t`, name: id }),
}))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: [string, unknown][] = []
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        is: () => q,
        then: (res: (v: unknown) => void) =>
          res({ data: rowsDb.filter(r => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v)), error: null }),
      }
      return q
    },
  }),
}))

import { encodePreview, parsePreview, previewBlocksRequest } from '@/lib/auth/preview-as'
import { requireCompanyAccess as rawAccess } from '@/lib/auth/company-access'

// W testach wygodniej czytać access i error z jednego obiektu
const requireCompanyAccess = async (...a: Parameters<typeof rawAccess>) =>
  (await rawAccess(...a)) as { error?: { status: number }; access?: Awaited<ReturnType<typeof rawAccess>> extends infer R ? R extends { access: infer A } ? A : never : never }

beforeEach(() => {
  sessionUser = null
  previewTarget = null
})

describe('ciasteczko podglądu', () => {
  it('koduje i odczytuje firmę i osobę', () => {
    const t = { companyId: '11111111-2222-3333-4444-555555555555', userId: 'abc-1' }
    expect(parsePreview(encodePreview(t))).toEqual(t)
  })
  it('odrzuca śmieci', () => {
    expect(parsePreview('')).toBeNull()
    expect(parsePreview('a')).toBeNull()
    expect(parsePreview('a:b:c')).toBeNull()
    expect(parsePreview("a:b' or 1=1")).toBeNull()
  })
})

describe('tylko odczyt', () => {
  it('przepuszcza odczyt', () => {
    expect(previewBlocksRequest('GET', '/api/invoices')).toBe(false)
    expect(previewBlocksRequest('HEAD', '/api/invoices')).toBe(false)
  })
  it('blokuje zapis', () => {
    expect(previewBlocksRequest('POST', '/api/invoices')).toBe(true)
    expect(previewBlocksRequest('PATCH', '/api/team/members/1')).toBe(true)
    expect(previewBlocksRequest('DELETE', '/api/documents/1')).toBe(true)
  })
  it('pozwala zakończyć podgląd i się wylogować', () => {
    expect(previewBlocksRequest('POST', '/api/nimda/podglad')).toBe(false)
    expect(previewBlocksRequest('DELETE', '/api/nimda/podglad')).toBe(false)
    expect(previewBlocksRequest('POST', '/api/auth/logout')).toBe(false)
  })
})

describe('requireCompanyAccess w podglądzie', () => {
  it('superadmin bez podglądu ma wszystko', async () => {
    sessionUser = { id: 'root', role: 'super_admin', email: 'r@t', name: 'root' }
    const r = await requireCompanyAccess('A', { permission: 'invoices' })
    expect(r.error).toBeUndefined()
    expect(r.access?.isSuperAdmin).toBe(true)
  })
  it('superadmin w podglądzie roli Kadry nie ma faktur, ma kadry', async () => {
    sessionUser = { id: 'root', role: 'super_admin', email: 'r@t', name: 'root' }
    previewTarget = { companyId: 'A', userId: 'hr1' }
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error?.status).toBe(403)
    const r = await requireCompanyAccess('A', { permission: 'hr' })
    expect(r.error).toBeUndefined()
    expect(r.access?.role).toBe('hr')
    expect(r.access?.isSuperAdmin).toBe(false)
    expect(r.access?.user.id).toBe('hr1')
    expect(r.access?.previewBy?.id).toBe('root')
  })
  it('podgląd Pracownika: tylko trasy z własnymi rekordami', async () => {
    sessionUser = { id: 'root', role: 'super_admin', email: 'r@t', name: 'root' }
    previewTarget = { companyId: 'A', userId: 'prac' }
    expect((await requireCompanyAccess('A')).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { ownOnly: true })).access?.ownOnly).toBe(true)
  })
  it('podgląd innej firmy nie zmienia dostępu w tej', async () => {
    sessionUser = { id: 'root', role: 'super_admin', email: 'r@t', name: 'root' }
    previewTarget = { companyId: 'B', userId: 'hr1' }
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).access?.isSuperAdmin).toBe(true)
  })
  it('zwykły użytkownik z podrobionym ciasteczkiem nic nie zyskuje', async () => {
    sessionUser = { id: 'hr1', role: 'client', email: 'h@t', name: 'hr1' }
    previewTarget = { companyId: 'A', userId: 'owner' }
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error?.status).toBe(403)
  })
})
