import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * BUG-003: osobne panele i uprawnienia dla właściciela, pracownika, księgowej, administratora i superadmina.
 * - panel po zalogowaniu (lib/auth/landing.ts) dla każdej roli,
 * - zapamiętany tryb panelu osobno dla każdego konta (lib/view-mode.ts),
 * - księgowa widzi wyłącznie przypisane firmy (serwer: lib/auth/company-access.ts),
 * - narzędzia księgowej tylko w firmach, gdzie jest księgową (lib/tax/access.ts).
 */

type Row = { user_id: string; company_id: string; role: string; permissions: string[] | null; deleted: boolean }
const db: { company_users: Row[] } = { company_users: [] }
let sessionUser: { id: string; role: string; email: string; name: string } | null = null

vi.mock('@/lib/session', () => ({ getSessionUser: async () => sessionUser }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: ((r: Row) => boolean)[] = []
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push(r => (r as unknown as Record<string, unknown>)[k] === v), q),
        in: (k: string, vs: unknown[]) => (
          filters.push(r => vs.includes((r as unknown as Record<string, unknown>)[k])),
          q
        ),
        is: () => q,
        order: () => q,
        range: () => q,
        then: (res: (v: unknown) => void) =>
          res({ data: db.company_users.filter(r => !r.deleted).filter(r => filters.every(f => f(r))), error: null }),
      }
      return q
    },
  }),
}))

// localStorage w środowisku node
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

import { landingPath, defaultViewMode, isAccountantOnly } from '@/lib/auth/landing'
import { bindViewModeUser, readViewMode, writeViewMode } from '@/lib/view-mode'
import {
  requireCompanyAccess,
  requireAccountantPanel,
  requireStaff,
  requireSuperAdminUser,
  companyIdsForUser,
  hasClientCompanies,
} from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'

const as = (id: string, role = 'client') => (sessionUser = { id, role, email: `${id}@t`, name: id })

beforeEach(() => {
  store.clear()
  sessionUser = null
  db.company_users = [
    // Firma A (klient 1): właściciel, administrator, pracownik, kadry, księgowa
    { user_id: 'owner', company_id: 'A', role: 'company_owner', permissions: null, deleted: false },
    { user_id: 'admin', company_id: 'A', role: 'company_admin', permissions: null, deleted: false },
    { user_id: 'prac', company_id: 'A', role: 'employee', permissions: null, deleted: false },
    { user_id: 'kadry', company_id: 'A', role: 'hr', permissions: null, deleted: false },
    { user_id: 'ksiegowa', company_id: 'A', role: 'accountant', permissions: null, deleted: false },
    // Firma B (klient 2): ta sama księgowa
    { user_id: 'owner2', company_id: 'B', role: 'company_owner', permissions: null, deleted: false },
    { user_id: 'ksiegowa', company_id: 'B', role: 'accountant', permissions: null, deleted: false },
    // Firma C (obca dla księgowej) i jej właściciel
    { user_id: 'owner3', company_id: 'C', role: 'company_owner', permissions: null, deleted: false },
    // Księgowa-klientka: właścicielka własnej firmy D, księgowa w firmie B
    { user_id: 'mieszana', company_id: 'D', role: 'company_owner', permissions: null, deleted: false },
    { user_id: 'mieszana', company_id: 'B', role: 'accountant', permissions: null, deleted: false },
    // Konto księgowe z rolą „Tylko podgląd” w cudzej firmie C
    { user_id: 'biuro', company_id: 'C', role: 'viewer', permissions: null, deleted: false },
    { user_id: 'biuro', company_id: 'E', role: 'company_owner', permissions: null, deleted: false },
    // Ta sama osoba Właścicielem i Księgową w swojej firmie F
    { user_id: 'oboje', company_id: 'F', role: 'company_owner', permissions: null, deleted: false },
    { user_id: 'oboje', company_id: 'F', role: 'accountant', permissions: null, deleted: false },
    // Usunięta firma: nie liczy się
    { user_id: 'ksiegowa', company_id: 'X', role: 'accountant', permissions: null, deleted: true },
  ]
})

describe('panel po zalogowaniu (każda rola)', () => {
  const base = { has_companies: true }
  it('superadmin → Panel superadmina', () => {
    expect(landingPath({ ...base, role: 'super_admin' }, null)).toBe('/nimda')
  })
  it('księgowa z kontem księgowym → Panel księgowej', () => {
    expect(landingPath({ ...base, role: 'accountant', company_accountant: true, client_companies: false }, null)).toBe(
      '/',
    )
    expect(landingPath({ ...base, role: 'accountant_admin', client_companies: true }, null)).toBe('/')
  })
  it('księgowa z kontem „client” albo „company_owner” bez własnej firmy → Panel księgowej (BUG-003)', () => {
    for (const role of ['client', 'company_owner']) {
      const u = { ...base, role, company_accountant: true, client_companies: false }
      expect(isAccountantOnly(u)).toBe(true)
      expect(landingPath(u, null)).toBe('/')
      // nawet gdy na tym urządzeniu kiedyś zapamiętano Panel klienta
      expect(landingPath(u, 'client')).toBe('/')
    }
  })
  it('właściciel, administrator, kadry, pracownik → Panel klienta', () => {
    for (const role of ['company_owner', 'company_admin', 'client']) {
      expect(landingPath({ ...base, role, company_accountant: false, client_companies: true }, null)).toBe('/client')
      // klient nie dostanie trybu księgowej, nawet gdy w przeglądarce zapisano „accountant”
      expect(defaultViewMode({ role, company_accountant: false, client_companies: true }, 'accountant')).toBe('client')
    }
  })
  it('klientka, która jest też księgową w innej firmie: jej ostatni wybór, domyślnie Panel klienta', () => {
    const u = { ...base, role: 'company_owner', company_accountant: true, client_companies: true }
    expect(landingPath(u, null)).toBe('/client')
    expect(landingPath(u, 'accountant')).toBe('/')
  })
  it('konto bez firmy → dołączenie do firmy (UA: konto prywatne wyłączone)', () => {
    expect(landingPath({ role: 'client', has_companies: false }, null)).toBe('/join')
    expect(landingPath({ role: 'client', has_companies: false, has_personal: true }, null)).toBe('/join')
    expect(landingPath({ role: 'client', has_companies: false, protocol_writer: true }, null)).toBe('/protokolant')
  })
})

describe('zapamiętany tryb panelu osobno dla każdego konta', () => {
  it('Panel klienta wybrany przez klienta nie przechodzi na księgową na tym samym komputerze', () => {
    bindViewModeUser('klient')
    writeViewMode('client')
    bindViewModeUser('ksiegowa')
    expect(readViewMode()).toBeNull()
    expect(defaultViewMode({ role: 'accountant', client_companies: true }, readViewMode())).toBe('accountant')
  })
  it('stary wspólny zapis (sk_view_mode) jest usuwany przy logowaniu', () => {
    store.set('sk_view_mode', 'client')
    bindViewModeUser('ksiegowa')
    expect(store.has('sk_view_mode')).toBe(false)
    expect(readViewMode()).toBeNull()
  })
  it('wybór konta wraca po ponownym logowaniu', () => {
    bindViewModeUser('mieszana')
    writeViewMode('accountant')
    bindViewModeUser(null)
    bindViewModeUser('mieszana')
    expect(readViewMode()).toBe('accountant')
  })
})

describe('księgowa widzi tylko przypisane firmy (serwer)', () => {
  it('lista firm księgowej: A i B, bez obcej C i bez usuniętej X', async () => {
    as('ksiegowa', 'client')
    expect((await companyIdsForUser(sessionUser!))?.sort()).toEqual(['A', 'B'])
    const p = await requireAccountantPanel()
    expect(p.error).toBeUndefined()
    expect(p.error ? null : p.scope?.sort()).toEqual(['A', 'B'])
  })
  it('dokumenty, rozliczenia i wiadomości obcej firmy → 403 (zmiana companyId w żądaniu)', async () => {
    as('ksiegowa', 'accountant')
    for (const view of ['documents', 'accounting', 'finance', 'invoices'] as const) {
      expect((await requireCompanyAccess('C', { view })).error?.status).toBe(403)
      expect((await requireCompanyAccess('A', { view })).error).toBeUndefined()
    }
    expect((await requireCompanyAccess('X')).error?.status).toBe(403)
  })
  it('Panel księgowej niedostępny dla właściciela, administratora i pracownika', async () => {
    for (const id of ['owner', 'admin', 'prac', 'kadry']) {
      as(id, 'company_owner')
      expect((await requireAccountantPanel()).error?.status).toBe(403)
      expect((await requireStaff()).error?.status).toBe(403)
    }
  })
  it('właściciel i administrator widzą tylko swoją firmę', async () => {
    as('owner', 'company_owner')
    expect((await requireCompanyAccess('A')).error).toBeUndefined()
    expect((await requireCompanyAccess('B')).error?.status).toBe(403)
    as('admin', 'client')
    expect((await requireCompanyAccess('A', { view: 'team' })).error).toBeUndefined()
    expect((await requireCompanyAccess('C')).error?.status).toBe(403)
  })
  it('pracownik: tylko własne dokumenty, żadnej innej części', async () => {
    as('prac')
    expect((await requireCompanyAccess('A', { view: 'documents', ownOnly: true })).error).toBeUndefined()
    expect((await requireCompanyAccess('A', { view: 'accounting' })).error?.status).toBe(403)
    expect(await companyIdsForUser(sessionUser!)).toEqual([])
  })
  it('narzędzia superadmina tylko dla superadmina', async () => {
    for (const [id, role] of [
      ['ksiegowa', 'accountant'],
      ['owner', 'company_owner'],
      ['biuro', 'accountant_admin'],
    ]) {
      as(id, role)
      expect((await requireSuperAdminUser()).error?.status).toBe(403)
    }
    as('root', 'super_admin')
    expect((await requireSuperAdminUser()).error).toBeUndefined()
    expect(await companyIdsForUser(sessionUser!)).toBeNull()
  })
  it('hasClientCompanies: księgowa bez własnej firmy = false, klientka-księgowa = true', async () => {
    expect(await hasClientCompanies('ksiegowa')).toBe(false)
    expect(await hasClientCompanies('mieszana')).toBe(true)
    expect(await hasClientCompanies('owner')).toBe(true)
  })
})

describe('narzędzia księgowej (zobowiązania, księgi, zamknięcia)', () => {
  const acc = async (id: string, role: string, company: string) => {
    as(id, role)
    const r = await requireCompanyAccess(company)
    if (r.error) throw new Error('brak dostępu')
    return r.access
  }
  it('księgowa firmy: tak', async () => {
    expect(isAccountantFor(await acc('ksiegowa', 'client', 'A'))).toBe(true)
    expect(isAccountantFor(await acc('mieszana', 'company_owner', 'B'))).toBe(true)
  })
  it('właściciel i administrator klienta: nie', async () => {
    expect(isAccountantFor(await acc('owner', 'company_owner', 'A'))).toBe(false)
    expect(isAccountantFor(await acc('admin', 'client', 'A'))).toBe(false)
  })
  it('konto księgowe z rolą „Tylko podgląd” w cudzej firmie: nie; we własnej firmie biura: tak', async () => {
    expect(isAccountantFor(await acc('biuro', 'accountant_admin', 'C'))).toBe(false)
    expect(isAccountantFor(await acc('biuro', 'accountant_admin', 'E'))).toBe(true)
  })
  it('Właściciel, który jest też Księgową tej firmy: tak', async () => {
    expect(isAccountantFor(await acc('oboje', 'client', 'F'))).toBe(true)
  })
  it('superadmin: tak', async () => {
    expect(isAccountantFor(await acc('root', 'super_admin', 'C'))).toBe(true)
  })
})
