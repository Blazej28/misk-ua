import { IS_UA } from '@/lib/country'
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Fałszywa baza: company_users jako tablica, filtry .eq/.is jak w PostgREST
const db: {
  company_users: { user_id: string; company_id: string; role: string; permissions: string[] | null; deleted: boolean }[]
} = {
  company_users: [],
}
let sessionUser: { id: string; role: string; email: string; name: string } | null = null

vi.mock('@/lib/session', () => ({ getSessionUser: async () => sessionUser }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const f: Record<string, unknown> = {}
      const filters: [string, unknown][] = []
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        is: () => q,
        order: () => q,
        range: () => q,
        limit: () => q,
        then: (res: (v: unknown) => void) => {
          const rows = db.company_users
            .filter(r => !r.deleted)
            .filter(r => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v))
          res({ data: rows, error: null })
        },
      }
      void f
      return q
    },
  }),
}))

import { companyIdsForUser, requireCompanyAccess, strongestMembership } from '@/lib/auth/company-access'
import { canView, effectivePermissions } from '@/lib/team'

beforeEach(() => {
  db.company_users = [
    { user_id: 'owner', company_id: 'A', role: 'company_owner', permissions: null, deleted: false },
    { user_id: 'owner', company_id: 'B', role: 'company_owner', permissions: null, deleted: false },
    { user_id: 'acc', company_id: 'A', role: 'accountant', permissions: null, deleted: false },
    { user_id: 'viewer', company_id: 'A', role: 'viewer', permissions: null, deleted: false },
    { user_id: 'kadry', company_id: 'A', role: 'hr', permissions: null, deleted: false },
    { user_id: 'prac', company_id: 'A', role: 'employee', permissions: ['documents', 'bank', 'team'], deleted: false },
    { user_id: 'agencja', company_id: 'A', role: 'invoicer', permissions: ['module:work_agency:full'], deleted: false },
    { user_id: 'gone', company_id: 'X', role: 'company_owner', permissions: null, deleted: true },
  ]
  sessionUser = null
})

const as = (id: string, role = 'client') => (sessionUser = { id, role, email: `${id}@t`, name: id })

describe('requireCompanyAccess', () => {
  it('rola „Tylko podgląd” widzi, ale nie zmienia (write)', async () => {
    as('viewer')
    expect((await requireCompanyAccess('A', { view: 'documents' })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { view: 'documents', write: true })).error?.status).toBe(403)
    as('owner')
    expect((await requireCompanyAccess('A', { view: 'documents', write: true })).error).toBeUndefined()
  })
  it('bez sesji → 401', async () => {
    const r = await requireCompanyAccess('A')
    expect(r.error?.status).toBe(401)
  })
  it('właściciel kilku firm widzi swoje firmy (scenariusz 1)', async () => {
    as('owner')
    expect((await requireCompanyAccess('A')).error).toBeUndefined()
    expect((await requireCompanyAccess('B')).error).toBeUndefined()
  })
  it('cudza firma → 403 (IDOR przez zmianę companyId)', async () => {
    as('acc', 'accountant')
    expect((await requireCompanyAccess('B')).error?.status).toBe(403)
  })
  it('rola "Administrator biura" (accountant_admin) nie daje dostępu do wszystkich firm', async () => {
    as('acc', 'accountant_admin')
    expect((await requireCompanyAccess('B')).error?.status).toBe(403)
  })
  it('superadmin ma dostęp', async () => {
    as('root', 'super_admin')
    expect((await requireCompanyAccess('B')).error).toBeUndefined()
  })
  it('firma usunięta → 403', async () => {
    as('gone')
    expect((await requireCompanyAccess('X')).error?.status).toBe(403)
  })
  it('„Tylko podgląd” nie ma uprawnienia invoices/ksef', async () => {
    as('viewer')
    expect((await requireCompanyAccess('A')).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { permission: 'ksef' })).error?.status).toBe(403)
  })
  it('odebranie uprawnienia działa od razu (scenariusz 11)', async () => {
    as('acc')
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error).toBeUndefined()
    db.company_users.find(r => r.user_id === 'acc')!.permissions = ['documents']
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error?.status).toBe(403)
    db.company_users = db.company_users.filter(r => r.user_id !== 'acc')
    expect((await requireCompanyAccess('A')).error?.status).toBe(403)
  })
  it('rola „Kadry” ma dostęp do Kadr i tylko do nich', async () => {
    as('kadry')
    expect((await requireCompanyAccess('A', { permission: 'hr' })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { permission: 'invoices' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { permission: 'finance' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('B', { permission: 'hr' })).error?.status).toBe(403)
  })
  it('„Tylko podgląd” nie ma dostępu do Kadr', async () => {
    as('viewer')
    expect((await requireCompanyAccess('A', { permission: 'hr' })).error?.status).toBe(403)
  })
  it('rola „Kadry” nie widzi faktur, kosztów ani finansów (podgląd)', async () => {
    as('kadry')
    for (const view of ['accounting', 'invoices', 'documents', 'finance'] as const) {
      expect((await requireCompanyAccess('A', { view })).error?.status).toBe(403)
    }
    expect((await requireCompanyAccess('A', { view: 'hr' })).error).toBeUndefined()
  })
  it('„Tylko podgląd” widzi księgowość, ale nie Kadry', async () => {
    as('viewer')
    expect((await requireCompanyAccess('A', { view: 'invoices' })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { view: 'finance' })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { view: 'hr' })).error?.status).toBe(403)
  })
  it.skipIf(IS_UA)('„Tylko agencja pracy”: moduł agencji tak, reszta firmy nie', async () => {
    as('agencja')
    const r = await requireCompanyAccess('A', { module: 'work_agency', write: true })
    expect(r.error).toBeUndefined()
    expect('access' in r && r.access).toMatchObject({ agencyOnly: true, ownOnly: true })
    for (const opts of [
      {},
      { module: 'projects' },
      { module: 'hr' },
      { view: 'invoices' },
      { ownOnly: true, module: 'projects' },
    ] as const)
      expect((await requireCompanyAccess('A', opts)).error?.status).toBe(403)
    expect((await requireCompanyAccess('B', { module: 'work_agency' })).error?.status).toBe(403)
    expect(await companyIdsForUser({ id: 'agencja', role: 'client' } as never)).toEqual([])
  })
  it('brak companyId → 400', async () => {
    as('owner')
    expect((await requireCompanyAccess('')).error?.status).toBe(400)
  })
})

describe('strongestMembership', () => {
  it('wybiera najmocniejszą rolę', () => {
    expect(strongestMembership([{ role: 'viewer' }, { role: 'company_owner' }, { role: 'accountant' }])?.role).toBe(
      'company_owner',
    )
  })
})

describe('canView', () => {
  it('fakturzysta widzi faktury i dokumenty, ale nie finanse ani Kadry', () => {
    const p = ['invoices', 'ksef']
    expect(canView('invoicer', p, 'invoices')).toBe(true)
    expect(canView('invoicer', p, 'documents')).toBe(true)
    expect(canView('invoicer', p, 'finance')).toBe(false)
    expect(canView('invoicer', p, 'hr')).toBe(false)
  })
  it('księgowa widzi całą księgowość i Kadry, ale nie Dostępy firmy', () => {
    const p = ['invoices', 'documents', 'ksef', 'finance', 'hr']
    for (const a of ['accounting', 'invoices', 'documents', 'finance', 'hr'] as const)
      expect(canView('accountant', p, a)).toBe(true)
    expect(canView('accountant', [...p, 'team'], 'team')).toBe(false)
  })
  it('Dostępy firmy tylko dla Właściciela i Administratora', () => {
    expect(canView('company_owner', ['team'], 'team')).toBe(true)
    expect(canView('company_admin', ['team'], 'team')).toBe(true)
    expect(canView('hr', ['hr'], 'team')).toBe(false)
    expect(canView('viewer', [], 'team')).toBe(false)
  })
  it('rola Kadry widzi tylko Kadry', () => {
    for (const a of ['accounting', 'invoices', 'documents', 'finance', 'team'] as const)
      expect(canView('hr', ['hr'], a)).toBe(false)
    expect(canView('hr', ['hr'], 'hr')).toBe(true)
  })
})

describe('rola Pracownik (tylko własne dokumenty)', () => {
  it('trasy bez ownOnly odmawiają Pracownikowi (także samo członkostwo)', async () => {
    as('prac')
    expect((await requireCompanyAccess('A')).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { view: 'documents' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { permission: 'documents' })).error?.status).toBe(403)
  })
  it('trasa z ownOnly wpuszcza go z flagą ownOnly i tylko uprawnieniem „documents”', async () => {
    as('prac')
    const r = await requireCompanyAccess('A', { view: 'documents', ownOnly: true })
    expect(r.error).toBeUndefined()
    expect(r.error ? null : r.access.ownOnly).toBe(true)
    expect(r.error ? null : r.access.permissions).toEqual(['documents'])
    expect((await requireCompanyAccess('A', { permission: 'bank', ownOnly: true })).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { view: 'invoices', ownOnly: true })).error?.status).toBe(403)
  })
  it('inne role mają ownOnly = false', async () => {
    as('viewer')
    const r = await requireCompanyAccess('A', { view: 'documents', ownOnly: true })
    expect(r.error ? null : r.access.ownOnly).toBe(false)
  })
  it('widzi tylko obszar dokumentów i nie da się mu nadać innych uprawnień', () => {
    expect(effectivePermissions('employee', ['documents', 'bank', 'team'])).toEqual(['documents'])
    expect(effectivePermissions('employee', null)).toEqual(['documents'])
    expect(canView('employee', ['documents'], 'documents')).toBe(true)
    for (const a of ['accounting', 'invoices', 'finance', 'bank', 'reports', 'hr', 'team', 'site_workers'] as const) {
      expect(canView('employee', ['documents'], a)).toBe(false)
    }
  })
})
