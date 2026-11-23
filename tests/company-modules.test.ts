import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanDisabledModules, moduleFlags, moduleForPath, MODULE_KEYS } from '@/lib/modules'

// Fałszywa baza: firmy z listą wyłączonych modułów i członkostwa
const db = {
  companies: [] as { id: string; disabled_modules: string[] | null }[],
  company_users: [] as { user_id: string; company_id: string; role: string; permissions: string[] | null }[],
}
let sessionUser: { id: string; role: string; email: string; name: string } | null = null

vi.mock('@/lib/session', () => ({ getSessionUser: async () => sessionUser }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: 'companies' | 'company_users') => {
      const filters: [string, unknown][] = []
      let inFilter: [string, unknown[]] | null = null
      const rows = () =>
        (db[table] as Record<string, unknown>[])
          .filter(r => filters.every(([k, v]) => r[k] === v))
          .filter(r => !inFilter || inFilter[1].includes(r[inFilter[0]]))
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        in: (k: string, v: unknown[]) => ((inFilter = [k, v]), q),
        is: () => q,
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => res({ data: rows(), error: null }),
      }
      return q
    },
  }),
}))

import { requireCompanyAccess } from '@/lib/auth/company-access'
import { companiesWithModuleDisabled, getCompanyModules } from '@/lib/modules/server'

beforeEach(() => {
  db.companies = [
    { id: 'A', disabled_modules: ['projects', 'warehouse'] },
    { id: 'B', disabled_modules: [] },
    { id: 'C', disabled_modules: null },
  ]
  db.company_users = [
    { user_id: 'owner', company_id: 'A', role: 'company_owner', permissions: null },
    { user_id: 'owner', company_id: 'B', role: 'company_owner', permissions: null },
  ]
  sessionUser = null
})

describe('moduły firmy – logika', () => {
  it('domyślnie wszystko włączone (pusta lista albo null)', () => {
    expect(Object.values(moduleFlags([])).every(Boolean)).toBe(true)
    expect(Object.values(moduleFlags(null)).every(Boolean)).toBe(true)
  })
  it('wyłączone moduły z listy, nieznane wpisy pomijane', () => {
    const f = moduleFlags(['projects', 'nieznany'])
    expect(f.projects).toBe(false)
    expect(f.recurring).toBe(true)
    expect(cleanDisabledModules(['hr', 'hr', 'x', 3])).toEqual(['hr'])
  })
  it('przewidziana flaga dla Pojazdów', () => {
    expect(MODULE_KEYS).toContain('vehicles')
  })
  it('strony należą do modułów, rdzeń do żadnego', () => {
    expect(moduleForPath('/invoices/recurring')).toBe('recurring')
    expect(moduleForPath('/invoices/projects/123')).toBe('projects')
    expect(moduleForPath('/hr/attendance')).toBe('hr')
    expect(moduleForPath('/client/insurance')).toBe('insurance')
    expect(moduleForPath('/pojazdy')).toBe('vehicles')
    expect(moduleForPath('/invoices')).toBeNull()
    expect(moduleForPath('/invoices/products')).toBeNull()
    expect(moduleForPath('/ksef')).toBeNull()
    expect(moduleForPath('/hrabia')).toBeNull()
  })
})

describe('moduły firmy – blokada na serwerze', () => {
  it('czyta flagi z bazy', async () => {
    expect((await getCompanyModules('A')).projects).toBe(false)
    expect((await getCompanyModules('C')).projects).toBe(true)
    expect([...(await companiesWithModuleDisabled(['A', 'B', 'C'], 'warehouse'))]).toEqual(['A'])
  })
  it('wyłączony moduł → 403 z komunikatem, włączony → dostęp', async () => {
    sessionUser = { id: 'owner', role: 'client', email: 'o@t', name: 'o' }
    const off = await requireCompanyAccess('A', { module: 'projects' })
    expect(off.error?.status).toBe(403)
    expect((await off.error!.json()).error).toMatch(/Moduł „Projekty i zakresy” jest wyłączony/)
    expect((await requireCompanyAccess('A', { module: 'hr' })).error).toBeUndefined()
    expect((await requireCompanyAccess('B', { module: 'projects' })).error).toBeUndefined()
    // bez wskazania modułu nic się nie zmienia
    expect((await requireCompanyAccess('A')).error).toBeUndefined()
  })
  it('superadmin też nie korzysta z wyłączonego modułu', async () => {
    sessionUser = { id: 'sa', role: 'super_admin', email: 's@t', name: 's' }
    expect((await requireCompanyAccess('A', { module: 'projects' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('B', { module: 'projects' })).error).toBeUndefined()
  })
})
