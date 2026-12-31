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

import { requireCompanyAccess } from '@/lib/auth/company-access'
import {
  accessToSave,
  DEFAULT_PERMISSIONS,
  effectiveModuleLevel,
  effectivePermissions,
  moduleLevels,
  moduleTokens,
} from '@/lib/team'

beforeEach(() => {
  db.company_users = [
    {
      user_id: 'owner',
      company_id: 'A',
      role: 'company_owner',
      permissions: ['module:warehouse:none'],
      deleted: false,
    },
    // Agnieszka: Administrator bez Narzędzi
    {
      user_id: 'agn',
      company_id: 'A',
      role: 'company_admin',
      permissions: ['invoices', 'documents', 'module:warehouse:none'],
      deleted: false,
    },
    // Magazynier: Tylko podgląd + pełny dostęp do Narzędzi, podgląd Projektów
    {
      user_id: 'mag',
      company_id: 'A',
      role: 'viewer',
      permissions: ['module:warehouse:full', 'module:projects:view'],
      deleted: false,
    },
    // Kadry: pełny dostęp do Pojazdów (spoza obszaru roli)
    { user_id: 'kadry', company_id: 'A', role: 'hr', permissions: ['hr', 'module:vehicles:full'], deleted: false },
    // Fakturzystka: Oferty wyłączone → Przetargi (moduł podrzędny) też
    {
      user_id: 'fak',
      company_id: 'A',
      role: 'invoicer',
      permissions: ['invoices', 'ksef', 'module:offers:none'],
      deleted: false,
    },
    {
      user_id: 'acc',
      company_id: 'A',
      role: 'accountant',
      permissions: ['invoices', 'module:offers:full'],
      deleted: false,
    },
    {
      user_id: 'prac',
      company_id: 'A',
      role: 'employee',
      permissions: ['documents', 'module:warehouse:full'],
      deleted: false,
    },
  ]
  sessionUser = null
})

const as = (id: string) => (sessionUser = { id, role: 'client', email: `${id}@t`, name: id })
const msg = async (r: { error?: Response }) => (r.error ? ((await r.error.json()) as { error: string }).error : null)

describe('Moduły dla każdej osoby osobno (Dostępy firmy → Moduły)', () => {
  it('Brak dostępu: Administrator bez Narzędzi dostaje 403 z wyjaśnieniem, inne moduły działają', async () => {
    as('agn')
    const r = await requireCompanyAccess('A', { view: 'invoices', module: 'warehouse' })
    expect(r.error?.status).toBe(403)
    expect(await msg(r)).toMatch(/Ви не маєте доступу до модуля «Magazyn/)
    expect((await requireCompanyAccess('A', { permission: 'invoices', module: 'projects' })).error).toBeUndefined()
  })
  it('Właściciela ograniczenia nie dotyczą', async () => {
    as('owner')
    expect((await requireCompanyAccess('A', { permission: 'invoices', module: 'warehouse' })).error).toBeUndefined()
  })
  it('Pełny dostęp do modułu działa bez uprawnienia roli (Tylko podgląd + Magazyn)', async () => {
    as('mag')
    expect((await requireCompanyAccess('A', { permission: 'invoices', module: 'warehouse' })).error).toBeUndefined()
    // poza tym modułem nadal tylko podgląd
    expect((await requireCompanyAccess('A', { permission: 'invoices', module: 'wz' })).error?.status).toBe(403)
  })
  it('Tylko podgląd: odczyt tak, zapis 403', async () => {
    as('mag')
    expect((await requireCompanyAccess('A', { view: 'invoices', module: 'projects' })).error).toBeUndefined()
    const w = await requireCompanyAccess('A', { permission: 'invoices', module: 'projects' })
    expect(w.error?.status).toBe(403)
    expect(await msg(w)).toMatch(/лише для перегляду/)
  })
  it('Pełny dostęp spoza obszaru roli: Kadry z Pojazdami', async () => {
    as('kadry')
    expect((await requireCompanyAccess('A', { view: 'fleet', module: 'vehicles' })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { view: 'fleet', module: 'insurance' })).error?.status).toBe(403)
  })
  it('Oferty wyłączone osobie: 403, inne moduły działają', async () => {
    as('fak')
    expect((await requireCompanyAccess('A', { view: 'invoices', module: 'offers' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { permission: 'invoices', module: 'projects' })).error).toBeUndefined()
  })
  it('Księgowa nadal nie widzi narzędzi właściciela, nawet z wpisem „pełny”', async () => {
    as('acc')
    expect((await requireCompanyAccess('A', { view: 'invoices', module: 'offers' })).error?.status).toBe(403)
    expect(
      effectiveModuleLevel('accountant', ['invoices'], moduleLevels('accountant', ['module:offers:full']), 'offers'),
    ).toBe('none')
  })
  it('Pracownik (tylko własne): wpisy modułów niczego nie otwierają', async () => {
    as('prac')
    expect((await requireCompanyAccess('A', { view: 'invoices', module: 'warehouse' })).error?.status).toBe(403)
    expect(accessToSave('employee', ['documents', 'module:warehouse:full'])).toEqual(['documents'])
  })
})

describe('Zapis i odczyt poziomów modułów', () => {
  it('wpisy modułów nie psują uprawnień roli', () => {
    expect(effectivePermissions('company_admin', ['invoices', 'module:warehouse:none'])).toEqual(['invoices'])
    expect(
      moduleLevels('company_admin', ['invoices', 'module:warehouse:none', 'module:xxx:full', 'module:si_msk:full']),
    ).toEqual({ warehouse: 'none' })
  })
  it('accessToSave czyści nieznane wpisy i zostawia poziomy', () => {
    expect(accessToSave('viewer', ['team', 'zzz', 'module:warehouse:view', 'module:warehouse:bad'])).toEqual([
      'team',
      'module:warehouse:view',
    ])
    expect(moduleTokens({ warehouse: 'full', offers: 'none' })).toEqual(['module:warehouse:full', 'module:offers:none'])
  })
  it('„Wg roli”: z uprawnień wynika pełny / podgląd / brak', () => {
    expect(effectiveModuleLevel('invoicer', ['invoices'], {}, 'warehouse')).toBe('full')
    expect(effectiveModuleLevel('viewer', [], {}, 'warehouse')).toBe('view')
    expect(effectiveModuleLevel('hr', ['hr'], {}, 'warehouse')).toBe('none')
    expect(effectiveModuleLevel('hr', ['hr'], {}, 'legalization')).toBe('full')
    expect(effectiveModuleLevel('company_owner', [], { warehouse: 'none' }, 'warehouse')).toBe('full')
  })
  it('szablon Kadry obejmuje godziny z budów (audyt 10.12)', () => {
    expect(DEFAULT_PERMISSIONS.hr).toEqual(['hr', 'site_workers'])
  })
})
