import { IS_UA } from '@/lib/country'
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
  it.skipIf(IS_UA)('domyślnie wszystko włączone (pusta lista albo null)', () => {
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
    // WZ od dostawców to osobny moduł – nie zależy od Projektów ani od WZ wystawianych
    expect(moduleForPath('/invoices/wz-od-dostawcow')).toBe('wz_received')
    expect(moduleForPath('/invoices/wz/1')).toBe('wz')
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
  it('moduł wyłączony przez właściciela nie odcina Księgowej (decyzja 17.12.2026)', async () => {
    db.company_users.push({ user_id: 'acc', company_id: 'A', role: 'accountant', permissions: null })
    sessionUser = { id: 'acc', role: 'accountant', email: 'a@t', name: 'a' }
    expect((await requireCompanyAccess('A', { module: 'projects' })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { module: 'warehouse' })).error).toBeUndefined()
  })
  it('superadmin też nie korzysta z wyłączonego modułu', async () => {
    sessionUser = { id: 'sa', role: 'super_admin', email: 's@t', name: 's' }
    expect((await requireCompanyAccess('A', { module: 'projects' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('B', { module: 'projects' })).error).toBeUndefined()
  })
})

describe('moduł kaucji gwarancyjnych', () => {
  it('jest na liście modułów i domyślnie włączony', async () => {
    expect(MODULE_KEYS).toContain('retention')
    expect(moduleFlags([]).retention).toBe(true)
    db.companies.push({ id: 'D', disabled_modules: ['retention'] })
    const { retentionEnabled } = await import('@/lib/modules/server')
    expect(await retentionEnabled('D')).toBe(false)
    expect(await retentionEnabled('B')).toBe(true)
    expect(await retentionEnabled(null)).toBe(true)
    expect([...(await companiesWithModuleDisabled(['B', 'D'], 'retention'))]).toEqual(['D'])
  })
  it('zatwierdzenie umowy bez modułu kaucji nie przenosi kaucji do projektu', async () => {
    const { projectPatchFromContract } = await import('@/lib/invoicing/contracts')
    const terms = {
      retention_base: 'gross' as const,
      retention_short_percent: 5,
      retention_short_days: 30,
      retention_long_percent: 5,
      retention_long_months: 60,
      deductions: [],
      contract_number: 'U/1',
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const project = { contract_number: null } as any
    expect(projectPatchFromContract(terms, project)).toMatchObject({
      retention_percent: 10,
      reminder_years: 5,
      contract_number: 'U/1',
    })
    expect(projectPatchFromContract(terms, project, false)).toEqual({ contract_number: 'U/1' })
  })
})

describe('moduł protokołów od protokolantów', () => {
  it('jest na liście, domyślnie włączony i blokuje swoją stronę', async () => {
    const { moduleForPath } = await import('@/lib/modules')
    expect(MODULE_KEYS).toContain('site_protocols')
    expect(moduleFlags([]).site_protocols).toBe(true)
    expect(moduleFlags(['site_protocols']).site_protocols).toBe(false)
    expect(moduleForPath('/invoices/protokoly-robot')).toBe('site_protocols')
    expect(moduleForPath('/invoices/protokoly-robot/abc')).toBe('site_protocols')
    expect(moduleForPath('/invoices/offers/protokoly')).toBe('offers')
  })
})

describe('moduł legalizacji pobytu', () => {
  it.skipIf(IS_UA)('ma własny wyłącznik i stronę, a wyłączenie Kadr wyłącza też legalizację', () => {
    expect(MODULE_KEYS).toContain('legalization')
    expect(moduleForPath('/hr/legalizacja')).toBe('legalization')
    expect(moduleForPath('/hr/employees')).toBe('hr')
    expect(moduleFlags(['legalization'])).toMatchObject({ hr: true, legalization: false })
    expect(moduleFlags(['hr'])).toMatchObject({ hr: false, legalization: false })
    expect(moduleFlags([])).toMatchObject({ hr: true, legalization: true })
  })
})
