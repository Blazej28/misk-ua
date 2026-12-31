import { IS_UA } from '@/lib/country'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

// Audyt P2-01: koordynator agencji bez Kadr nie otwiera teczki dowolnego pracownika przez skierowanie do pracy.
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))

const ORDER = '11111111-1111-4111-8111-111111111111'
const KADRY = '22222222-2222-4222-8222-222222222222'
const AGENCJA = '33333333-3333-4333-8333-333333333333'

const user = (id: string) => (me = { id, role: 'client', email: `${id}@x.pl`, name: id })
const place = async (worker_id: string) => {
  const { POST } = await import('@/app/api/agencja-pracy/przydzialy/route')
  const body = { company_id: 'X', agency: 'first', order_id: ORDER, worker_id, start_date: '2027-01-04' }
  return POST(new NextRequest('https://x/api', { method: 'POST', body: JSON.stringify(body) }))
}
const folder = async (id: string) => {
  const { GET } = await import('@/app/api/hr/attendance/documents/route')
  return GET(new NextRequest(`https://x/api?workerId=${id}`))
}
const people = async () => {
  const { GET } = await import('@/app/api/agencja-pracy/route')
  const r = await GET(new NextRequest('https://x/api?company_id=X'))
  return ((await r.json()).workers as { id: string }[]).map(w => w.id)
}

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [{ id: 'X', name: 'Firma', deleted_at: null, is_demo: false, disabled_modules: [] }]
  store.company_users = [
    // Moduł agencji i faktury, bez Kadr (nie jest to rola „Tylko agencja pracy”)
    { company_id: 'X', user_id: 'koordynator', role: 'invoicer', permissions: ['invoices', 'module:work_agency:full'] },
    { company_id: 'X', user_id: 'wlasciciel', role: 'company_owner', permissions: null },
  ]
  store.attendance_workers = [
    { id: KADRY, company_id: 'X', first_name: 'Anna', last_name: 'Biurowa', phone: '500', archived_at: null },
    { id: AGENCJA, company_id: 'X', first_name: 'Jan', last_name: 'Spawacz', phone: '501', archived_at: null },
  ]
  store.agency_orders = [
    { id: ORDER, company_id: 'X', agency_id: null, client_name: 'Stocznia', job: 'Spawacz', service: 'temp' },
  ]
  store.agency_candidates = [{ id: 'k', company_id: 'X', agency_id: null, worker_id: AGENCJA, name: 'Jan' }]
  store.agency_placements = []
  store.attendance_worker_documents = [
    { id: 'd1', company_id: 'X', worker_id: KADRY, kind: 'medical', name: 'badania.pdf' },
  ]
})

describe('agencja pracy: teczka pracownika spoza agencji', () => {
  it.skipIf(IS_UA)('koordynator bez Kadr nie skieruje osoby z Kadr i nie otworzy jej teczki', async () => {
    user('koordynator')
    const r = await place(KADRY)
    expect(r.status).toBe(400)
    expect((await r.json()).error).toContain('Wybierz pracownika agencji')
    expect(store.agency_placements).toHaveLength(0)
    expect((await folder(KADRY)).status).toBe(403)
  })
  it.skipIf(IS_UA)('koordynator bez Kadr dostaje listę tylko pracowników agencji, a ich teczki otwiera', async () => {
    user('koordynator')
    expect(await people()).toEqual([AGENCJA])
    expect((await folder(AGENCJA)).status).toBe(200)
    expect((await place(AGENCJA)).status).toBe(201)
  })
  it.skipIf(IS_UA)('osoba z Kadrami nadal kieruje każdego i widzi całą kartotekę', async () => {
    user('wlasciciel')
    expect((await people()).sort()).toEqual([KADRY, AGENCJA])
    expect((await place(KADRY)).status).toBe(201)
  })
})
