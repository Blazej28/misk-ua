import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'

/**
 * Audyt 360° (A02): macierz dwie firmy × wszystkie role × uprawnienia na prawdziwym strażniku, a nie na wzorcu w kodzie.
 * Tabela niżej jest wpisana ręcznie – ma się nie zgodzić, gdy ktoś zmieni role albo strażnika przez pomyłkę.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  user: null as null | { id: string; role: string; name: string; email: string },
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => h.user,
  getSession: async () => (h.user ? { uid: h.user.id } : null),
}))
vi.mock('@/lib/modules/server', async original => ({
  ...(await original<typeof import('@/lib/modules/server')>()),
  moduleDisabledMessage: async () => null,
}))

import { OFFICE_SUSPENDED_TEXT, requireCompanyAccess } from '@/lib/auth/company-access'
import { SUPERADMIN_CONFIRM_TEXT } from '@/lib/auth/superadmin-audit'
import { guardCompanyBookings } from '@/lib/bookings/api'
import { commGuard } from '@/lib/client-comm/guard'
import { guardCompany, guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { guardCompanyTires } from '@/lib/przechowalnia/api'
import { TEAM_ROLES, type TeamRole } from '@/lib/team'
import { guardCompanyVehicleHistory } from '@/lib/vehicle-history/api'

type Opts = NonNullable<Parameters<typeof requireCompanyAccess>[1]>

const member = (user_id: string, company_id: string, role: string, permissions: string[] | null = null) => ({
  id: `${user_id}-${company_id}-${role}`,
  user_id,
  company_id,
  role,
  permissions,
})
const as = (id: string, role = 'client') => (h.user = { id, role, name: id, email: `${id}@example.test` })
const status = async (company: string, opts: Opts = {}) =>
  (await requireCompanyAccess(company, opts)).error?.status ?? 200

beforeEach(() => {
  h.db = new FakeDb()
  h.db.tables.company_users = [
    ...TEAM_ROLES.map(r => member(`a-${r}`, 'A', r)),
    ...TEAM_ROLES.map(r => member(`b-${r}`, 'B', r)),
    // Firma „S” to biuro zawieszone przez MiSK
    ...TEAM_ROLES.map(r => member(`s-${r}`, 'S', r)),
  ]
  h.db.tables.office_commission_offices = [{ company_id: 'S', suspended_at: '2026-12-01T00:00:00Z' }]
  h.user = null
})

const O = 'company_owner'
const A = 'company_admin'
const K = 'accountant'
const H = 'hr'
const F = 'invoicer'
const V = 'viewer'

/** Kto wchodzi we własnej firmie. Pracownik (employee) nie wchodzi nigdzie bez `ownOnly`. */
const MATRIX: [string, Opts, TeamRole[]][] = [
  ['odczyt bez obszaru', {}, [O, A, K, H, F, V]],
  ['odczyt: księgowość', { view: 'accounting' }, [O, A, K, F, V]],
  ['odczyt: faktury', { view: 'invoices' }, [O, A, K, F, V]],
  ['odczyt: dokumenty', { view: 'documents' }, [O, A, K, F, V]],
  ['odczyt: podatki', { view: 'finance' }, [O, A, K, V]],
  ['odczyt: bank', { view: 'bank' }, [O, A, K, V]],
  ['odczyt: pojazdy i polisy', { view: 'fleet' }, [O, A, K, V]],
  ['odczyt: kadry', { view: 'hr' }, [O, A, K, H]],
  ['odczyt: zestawienia', { view: 'reports' }, [O]],
  ['odczyt: pracownicy na budowach', { view: 'site_workers' }, [O, A, H]],
  ['odczyt: dostępy firmy', { view: 'team' }, [O, A]],
  ['odczyt własnych dokumentów', { view: 'documents', ownOnly: true }, [O, A, K, F, V, 'employee']],
  ['zapis bez obszaru', { write: true }, [O, A, K, H, F]],
  ['zapis: faktury', { permission: 'invoices', write: true }, [O, A, K, F]],
  ['zapis: dokumenty', { permission: 'documents', write: true }, [O, A, K]],
  ['zapis: KSeF', { permission: 'ksef', write: true }, [O, A, K, F]],
  ['zapis: podatki', { permission: 'finance', write: true }, [O, A, K]],
  ['zapis: bank', { permission: 'bank', write: true }, [O, A, K]],
  ['zapis: kadry', { permission: 'hr', write: true }, [O, A, K, H]],
  ['zapis: dostępy firmy', { permission: 'team', write: true }, [O, A]],
]

describe('macierz dostępu: dwie firmy × role', () => {
  for (const [name, opts, allowed] of MATRIX)
    it(name, async () => {
      for (const role of TEAM_ROLES)
        for (const [mine, other] of [
          ['A', 'B'],
          ['B', 'A'],
        ]) {
          as(`${mine.toLowerCase()}-${role}`)
          expect(await status(mine, opts), `${role} we własnej firmie`).toBe(allowed.includes(role) ? 200 : 403)
          expect(await status(other, opts), `${role} w cudzej firmie`).toBe(403)
        }
    })

  it('bez logowania 401, bez firmy 400', async () => {
    expect(await status('A')).toBe(401)
    as('a-company_owner')
    expect(await status('')).toBe(400)
  })

  it('mocna rola w jednej firmie nie wzmacnia słabej w drugiej', async () => {
    h.db.tables.company_users.push(member('x', 'A', V), member('x', 'B', O))
    as('x')
    expect(await status('B', { permission: 'invoices', write: true })).toBe(200)
    expect(await status('A', { permission: 'invoices', write: true })).toBe(403)
    expect(await status('A', { view: 'hr' })).toBe(403)
  })
})

describe('zmienione uprawnienia działają od następnego żądania', () => {
  const row = (id: string) => h.db.tables.company_users.find(r => r.user_id === id)!

  it('odebranie i dodanie uprawnienia', async () => {
    as('a-accountant')
    row('a-accountant').permissions = ['invoices']
    expect(await status('A', { permission: 'finance', write: true })).toBe(403)
    expect(await status('A', { permission: 'invoices', write: true })).toBe(200)
    row('a-accountant').permissions = ['finance']
    expect(await status('A', { permission: 'finance', write: true })).toBe(200)
    expect(await status('A', { permission: 'invoices', write: true })).toBe(403)
  })
  it('„Tylko podgląd” z dopisanym uprawnieniem nadal nie zapisuje', async () => {
    as('a-viewer')
    row('a-viewer').permissions = ['invoices', 'hr']
    expect(await status('A', { permission: 'hr' })).toBe(200)
    expect(await status('A', { permission: 'hr', write: true })).toBe(403)
  })
  it('degradacja i odebranie dostępu', async () => {
    as('a-company_owner')
    expect(await status('A', { permission: 'team', write: true })).toBe(200)
    row('a-company_owner').role = 'employee'
    expect(await status('A')).toBe(403)
    h.db.tables.company_users = h.db.tables.company_users.filter(r => r.user_id !== 'a-company_owner')
    expect(await status('A', { ownOnly: true })).toBe(403)
  })
})

/** Strażnicy modułów na prawdziwym kodzie: [nazwa, odczyt, zapis]. */
type Guarded = Promise<{ error?: Response }>
const WRAPPERS: [string, ((c: string) => Guarded) | null, (c: string) => Guarded][] = [
  ['faktury', c => guardCompany(c), c => guardCompany(c, 'invoices', undefined, undefined, true)],
  ['przechowalnia opon', c => guardCompanyTires(c), c => guardCompanyTires(c, true)],
  ['wizyty', c => guardCompanyBookings(c), c => guardCompanyBookings(c, true)],
  ['historia pojazdów', c => guardCompanyVehicleHistory(c), c => guardCompanyVehicleHistory(c, true)],
  ['ustawienia programu', null, c => guardCompanyAdmin(c)],
  ['komunikacja z klientami', c => commGuard(c, 'view'), c => commGuard(c, 'manage')],
]

describe('strażnicy modułów rozróżniają odczyt i zapis', () => {
  const text = async (g: { error?: Response }) => ((await g.error?.json()) as { error?: string } | undefined)?.error

  for (const [name, read, write] of WRAPPERS) {
    it(`${name}: właściciel zapisuje u siebie, nie u obcych`, async () => {
      as('a-company_owner')
      expect((await write('A')).error).toBeUndefined()
      expect((await write('B')).error?.status).toBe(403)
      if (read) expect((await read('B')).error?.status).toBe(403)
    })
    it(`${name}: „Tylko podgląd” z uprawnieniem do faktur nie zapisuje`, async () => {
      h.db.tables.company_users.push(member('v', 'A', V, ['invoices']))
      as('v')
      expect((await write('A')).error?.status).toBe(403)
    })
    it(`${name}: zawieszone biuro ogląda, ale nie zapisuje`, async () => {
      as('s-company_owner')
      if (read) expect((await read('S')).error).toBeUndefined()
      expect(await text(await write('S'))).toBe(OFFICE_SUSPENDED_TEXT)
    })
    it(`${name}: superadmin bez potwierdzonego wejścia nie zapisuje`, async () => {
      as('root', 'super_admin')
      if (read) expect((await read('A')).error).toBeUndefined()
      expect(await text(await write('A'))).toBe(SUPERADMIN_CONFIRM_TEXT)
    })
  }
})
