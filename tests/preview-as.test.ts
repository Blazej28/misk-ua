import { describe, it, expect, vi, beforeEach } from 'vitest'

// „Widok jako użytkownik X” superadmina: ciasteczko i liczenie dostępu jak u tej osoby
const rowsDb: { user_id: string; company_id: string; role: string; permissions: string[] | null }[] = [
  { user_id: 'hr1', company_id: 'A', role: 'hr', permissions: null },
  { user_id: 'prac', company_id: 'A', role: 'employee', permissions: null },
  { user_id: 'owner', company_id: 'A', role: 'company_owner', permissions: null },
]
type U = {
  id: string
  role: string
  email: string
  name: string
  previewBy?: { id: string; name: string; email: string }
}
let sessionUser: U | null = null
const root = { id: 'root', email: 'r@t', name: 'root' }
// Tak zwraca getSessionUser w trakcie widoku: oglądaną osobę z polem previewBy
const viewAs = (id: string): U => ({ id, role: 'client', email: `${id}@t`, name: id, previewBy: root })

vi.mock('@/lib/session', () => ({ getSessionUser: async () => sessionUser }))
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
          res({
            data: rowsDb.filter(r => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v)),
            error: null,
          }),
      }
      return q
    },
  }),
}))

import { encodePreview, parsePreview } from '@/lib/auth/preview-as'
import { requireCompanyAccess as rawAccess } from '@/lib/auth/company-access'

// W testach wygodniej czytać access i error z jednego obiektu
const requireCompanyAccess = async (...a: Parameters<typeof rawAccess>) =>
  (await rawAccess(...a)) as {
    error?: { status: number }
    access?: Awaited<ReturnType<typeof rawAccess>> extends infer R ? (R extends { access: infer A } ? A : never) : never
  }

beforeEach(() => {
  sessionUser = null
})

describe('ciasteczko podglądu', () => {
  const secret = 'test-secret-preview-1234'
  it('koduje i odczytuje firmę i osobę', () => {
    const t = { companyId: '11111111-2222-3333-4444-555555555555', userId: 'abc-1' }
    expect(parsePreview(encodePreview({ ...t, by: 'root' }, Date.now(), secret), { by: 'root', secret })).toEqual(t)
  })
  it('bez firmy wejścia zapisuje 0', () => {
    expect(
      parsePreview(encodePreview({ companyId: '', userId: 'u1', by: 'root' }, Date.now(), secret), { secret }),
    ).toEqual({ companyId: '0', userId: 'u1' })
  })
  it('odrzuca śmieci', () => {
    expect(parsePreview('', { secret })).toBeNull()
    expect(parsePreview('a', { secret })).toBeNull()
    expect(parsePreview('a:b:c', { secret })).toBeNull()
    expect(parsePreview("a:b' or 1=1", { secret })).toBeNull()
  })
})

describe('requireCompanyAccess w widoku jako', () => {
  it('superadmin bez widoku ma wszystko', async () => {
    sessionUser = { ...root, role: 'super_admin' }
    const r = await requireCompanyAccess('A', { permission: 'invoices' })
    expect(r.error).toBeUndefined()
    expect(r.access?.isSuperAdmin).toBe(true)
  })
  it('widok jako Kadry: nie ma faktur, ma kadry', async () => {
    sessionUser = viewAs('hr1')
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error?.status).toBe(403)
    const r = await requireCompanyAccess('A', { permission: 'hr' })
    expect(r.error).toBeUndefined()
    expect(r.access?.role).toBe('hr')
    expect(r.access?.isSuperAdmin).toBe(false)
    expect(r.access?.user.id).toBe('hr1')
    expect(r.access?.previewBy?.id).toBe('root')
  })
  it('widok jako Pracownik: tylko trasy z własnymi rekordami', async () => {
    sessionUser = viewAs('prac')
    expect((await requireCompanyAccess('A')).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { ownOnly: true })).access?.ownOnly).toBe(true)
  })
  it('firma, której oglądana osoba nie ma: brak dostępu (nie więcej niż ona)', async () => {
    sessionUser = viewAs('hr1')
    expect((await requireCompanyAccess('B')).error?.status).toBe(403)
  })
})
