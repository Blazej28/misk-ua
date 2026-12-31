import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = []
      let patch: Row | null = null
      const rows = () => (db[table] ?? []).filter(r => filters.every(f => f(r)))
      const same = (a: unknown, b: unknown) =>
        Array.isArray(a) ? `{${(a as string[]).map(x => `"${x}"`).join(',')}}` === b : a === b
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        update: (p: Row) => ((patch = p), q),
        insert: (r: Row) => {
          ;(db[table] ??= []).push({ id: `n${db[table].length}`, status: 'pending', ...r })
          return Promise.resolve({ data: null, error: null })
        },
        eq: (k: string, v: unknown) => (filters.push(r => same(r[k], v)), q),
        in: (k: string, v: unknown[]) => (filters.push(r => v.includes(r[k])), q),
        maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
        then: (res: (v: unknown) => void) => {
          const list = rows()
          if (patch) for (const r of list) Object.assign(r, patch)
          return res({ data: list.map(r => ({ ...r })), error: null })
        },
      }
      return q
    },
  }),
}))
const who = { id: 'jan', role: 'invoicer' as string, previewBy: undefined as unknown }
vi.mock('@/lib/auth/company-access', () => ({
  jsonError: (status: number, error: string) => Response.json({ error }, { status }),
  requireCompanyAccess: async () => ({
    access: {
      user: { id: who.id, name: who.id, email: `${who.id}@x.test` },
      role: who.role,
      isSuperAdmin: false,
      previewBy: who.previewBy,
    },
  }),
}))
const mails: string[][] = []
vi.mock('@/lib/team-server', () => ({
  appUrl: () => 'https://x.test',
  trySendEmail: async (to: string[], subject: string) => (mails.push([to.join(','), subject]), true),
}))
vi.mock('@/lib/join-request', () => ({ ownersOf: async () => [{ id: 'szef', email: 'szef@x.test', phone: null }] }))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 1 }))
vi.mock('@/lib/onboarding/server', () => ({ noteModulesChanged: async () => undefined }))
vi.mock('@/lib/modules/addons-server', () => ({
  blockedAddons: async () => ({ consent: [], locked: [] }),
  higherPackageText: () => '',
  syncAddons: async () => undefined,
  companyAddonsView: async () => ({ failed: true }),
}))

const limit = { hits: 0 }
vi.mock('@/lib/security/ip-rate-limit', () => ({
  keyRateLimited: async (_b: string, _k: string, max: number) => ++limit.hits > max,
}))

import { GET, PATCH, POST } from '@/app/api/company-modules/prosby/route'
import { GET as brandGet, PUT as brandPut } from '@/app/api/company-brand/route'
import { setCompanyModules } from '@/lib/modules/server'
import type { NextRequest } from 'next/server'

const as = (id: string, role: string) => Object.assign(who, { id, role, previewBy: undefined })
const req = (body?: object) =>
  ({
    nextUrl: new URL('https://x.test/?companyId=A'),
    json: async () => ({ companyId: 'A', ...body }),
  }) as unknown as NextRequest
const ID = '00000000-0000-4000-8000-000000000001'

beforeEach(() => {
  mails.length = 0
  limit.hits = 0
  db.companies = [
    { id: 'A', name: 'Firma A', disabled_modules: ['warehouse', 'hr', 'legalization'], brand_color: '#15803d' },
  ]
  db.users = [
    { id: 'jan', email: 'jan@x.test', brand_color: null },
    { id: 'szef', email: 'szef@x.test', brand_color: null },
  ]
  db.company_users = [
    { company_id: 'A', user_id: 'jan', role: 'invoicer', permissions: null },
    { company_id: 'A', user_id: 'szef', role: 'company_owner', permissions: null },
  ]
  db.module_requests = []
  db.client_notifications = []
})
const ask = (key: string) =>
  db.module_requests.push({ id: ID, company_id: 'A', user_id: 'jan', module_key: key, note: null, status: 'pending' })

describe('prośba o moduł', () => {
  it('pracownik prosi: szef dostaje dzwonek i e-mail, a moduł zostaje wyłączony', async () => {
    as('jan', 'invoicer')
    expect((await POST(req({ module: 'warehouse', note: ' Liczę towar ' }))).status).toBe(200)
    expect(db.module_requests[0]).toMatchObject({ user_id: 'jan', module_key: 'warehouse', note: 'Liczę towar' })
    expect(db.companies[0].disabled_modules).toContain('warehouse')
    expect(db.client_notifications).toHaveLength(1)
    expect(db.client_notifications[0]).toMatchObject({ assigned_to: 'szef' })
    expect(mails[0][0]).toBe('szef@x.test')
    // druga taka sama prośba nie wysyła drugiego powiadomienia
    expect((await POST(req({ module: 'warehouse' }))).status).toBe(409)
    expect(mails).toHaveLength(1)
  })

  it('wysyłanie i cofanie w kółko nie zasypuje szefa mailami', async () => {
    as('jan', 'invoicer')
    let last = 200
    for (let i = 0; i < 40; i++) {
      last = (await POST(req({ module: 'warehouse' }))).status
      for (const r of db.module_requests) r.status = 'cancelled'
    }
    expect(last).toBe(429)
    expect(mails).toHaveLength(20)
  })

  it('nie prosi się o moduł włączony ani nieznany; właściciel i księgowa nie proszą', async () => {
    as('jan', 'invoicer')
    expect((await POST(req({ module: 'projects' }))).status).toBe(409)
    expect((await POST(req({ module: 'cokolwiek' }))).status).toBe(400)
    as('szef', 'company_owner')
    expect((await POST(req({ module: 'warehouse' }))).status).toBe(400)
    as('ewa', 'accountant')
    expect((await POST(req({ module: 'warehouse' }))).status).toBe(403)
    expect(db.module_requests).toHaveLength(0)
  })

  it('włącza tylko właściciel; pracownik i administrator nie mogą', async () => {
    ask('warehouse')
    for (const role of ['invoicer', 'company_admin']) {
      as('inny', role)
      expect((await PATCH(req({ id: ID, action: 'wlacz' }))).status).toBe(403)
    }
    expect(db.companies[0].disabled_modules).toContain('warehouse')
    as('szef', 'company_owner')
    expect((await PATCH(req({ id: ID, action: 'wlacz' }))).status).toBe(200)
    expect(db.companies[0].disabled_modules).not.toContain('warehouse')
    expect(db.module_requests[0]).toMatchObject({ status: 'approved', decided_by: 'szef' })
    // odpowiedź dokładnie raz
    expect(mails.filter(m => m[0] === 'jan@x.test')).toHaveLength(1)
  })

  it.skipIf(IS_UA)('część innego modułu włącza się razem z nadrzędnym', async () => {
    ask('legalization')
    as('szef', 'company_owner')
    expect((await PATCH(req({ id: ID, action: 'wlacz' }))).status).toBe(200)
    expect(db.companies[0].disabled_modules).toEqual(['warehouse'])
  })

  it('włączenie zwykłym przełącznikiem też spełnia prośbę', async () => {
    ask('warehouse')
    await setCompanyModules('A', { warehouse: true }, { isSuperAdmin: false, userId: 'szef' })
    expect(db.module_requests[0].status).toBe('approved')
  })

  it('„nie teraz” i wycofanie: moduł bez zmian, cudzej prośby nie da się wycofać', async () => {
    ask('warehouse')
    as('ola', 'invoicer')
    expect((await PATCH(req({ id: ID, action: 'cofnij' }))).status).toBe(409)
    as('szef', 'company_owner')
    expect((await PATCH(req({ id: ID, action: 'nie-teraz' }))).status).toBe(200)
    expect(db.module_requests[0].status).toBe('declined')
    expect(db.companies[0].disabled_modules).toContain('warehouse')
    expect((await PATCH(req({ id: ID, action: 'wlacz' }))).status).toBe(409)
  })

  it('pracownik nie widzi próśb innych osób', async () => {
    ask('warehouse')
    as('ola', 'invoicer')
    expect(await (await GET(req())).json()).toEqual({ mine: [] })
    as('szef', 'company_owner')
    expect((await (await GET(req())).json()).pending).toHaveLength(1)
  })
})

describe('kolor programu', () => {
  it('własny kolor zmienia program tylko tej osobie', async () => {
    as('jan', 'employee')
    expect((await brandPut(req({ color: '#db2777', scope: 'moje' }))).status).toBe(200)
    expect(await (await brandGet(req())).json()).toMatchObject({
      color: '#db2777',
      company: '#15803d',
      mine: '#db2777',
    })
    as('szef', 'company_owner')
    expect(await (await brandGet(req())).json()).toMatchObject({ color: '#15803d', mine: null })
    expect(db.companies[0].brand_color).toBe('#15803d')
  })

  it('kolor firmy zmienia administrator, a nie pracownik ani podgląd „jako”', async () => {
    as('jan', 'invoicer')
    expect((await brandPut(req({ color: '#db2777' }))).status).toBe(403)
    who.previewBy = { id: 'sa' }
    expect((await brandPut(req({ color: '#db2777', scope: 'moje' }))).status).toBe(403)
    as('szef', 'company_owner')
    expect((await brandPut(req({ color: '#db2777' }))).status).toBe(200)
    expect(db.companies[0].brand_color).toBe('#db2777')
  })
})
