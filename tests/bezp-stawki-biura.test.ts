import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

// koszt godziny pracownika (office_staff_rates) jest osobny dla każdego biura –
// biuro Y nie widzi ani nie zmienia stawki ustawionej przez biuro Z dla wspólnej osoby.
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method, body: body ? JSON.stringify(body) : undefined })

const ownerY = { id: 'oy', role: 'accountant', email: 'oy@y.pl', name: 'Szef Y' }

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [
    { id: 'Y', name: 'Biuro Y', nip: '1', deleted_at: null },
    { id: 'Z', name: 'Biuro Z', nip: '2', deleted_at: null },
    { id: 'K', name: 'Klient wspólny', nip: '3', deleted_at: null },
  ]
  store.users = [
    ownerY,
    { id: 'oz', role: 'accountant', email: 'oz@z.pl', name: 'Szef Z' },
    { id: 'd', role: 'accountant', email: 'd@x.pl', name: 'Księgowa D' },
  ]
  store.company_users = [
    { id: '1', company_id: 'Y', user_id: 'oy', role: 'company_owner', permissions: null },
    { id: '2', company_id: 'K', user_id: 'oy', role: 'accountant', permissions: null },
    { id: '3', company_id: 'Z', user_id: 'oz', role: 'company_owner', permissions: null },
    { id: '4', company_id: 'K', user_id: 'oz', role: 'accountant', permissions: null },
    {
      id: '5',
      company_id: 'K',
      user_id: 'd',
      role: 'accountant',
      permissions: null,
      // złączenie users:user_id (atrapa bazy nie robi złączeń)
      users: { id: 'd', name: 'Księgowa D', email: 'd@x.pl', role: 'accountant' },
    },
  ]
  store.office_time_entries = [
    {
      id: 't1',
      user_id: 'd',
      company_id: 'K',
      work_date: '2026-12-02',
      minutes: 60,
      note: 'x',
      source: 'manual',
      created_at: '2026-12-02',
    },
  ]
  store.office_staff_rates = [{ office_key: 'Z', user_id: 'd', hourly_cost: 87.65, updated_by: 'oz' }]
  me = ownerY
})

describe('stawki pracowników per biuro', () => {
  it('raport biura Y nie pokazuje stawki ustawionej przez biuro Z', async () => {
    const { GET } = await import('@/app/api/office/time/route')
    const res = await GET(req('/api/office/time?month=2026-12&view=report&office=Y'))
    expect(res.status).toBe(200)
    expect(JSON.stringify(await res.json())).not.toContain('87.65')
  })

  it('zmiana i usunięcie stawki z biura Y nie ruszają stawki biura Z', async () => {
    const { POST } = await import('@/app/api/office/time/route')
    const r1 = await POST(
      req('/api/office/time', 'POST', { action: 'rate', user_id: 'd', hourly_cost: 50, office: 'Y' }),
    )
    expect(r1.status).toBe(200)
    const r2 = await POST(
      req('/api/office/time', 'POST', { action: 'rate', user_id: 'd', hourly_cost: null, office: 'Y' }),
    )
    expect(r2.status).toBe(200)
    const z = store.office_staff_rates.filter(r => r.office_key === 'Z')
    expect(z).toHaveLength(1)
    expect(z[0].hourly_cost).toBe(87.65)
  })

  it('biuro Y widzi własną stawkę', async () => {
    store.office_staff_rates.push({ office_key: 'Y', user_id: 'd', hourly_cost: 61.23, updated_by: 'oy' })
    const { GET } = await import('@/app/api/office/time/route')
    const res = await GET(req('/api/office/time?month=2026-12&view=report&office=Y'))
    const txt = JSON.stringify(await res.json())
    expect(txt).toContain('61.23')
    expect(txt).not.toContain('87.65')
  })
})

describe('D2-13: czas innego biura przy wspólnym kliencie', () => {
  it('raport biura Y nie pokazuje czasu szefa biura Z', async () => {
    store.office_time_entries.push({
      id: 't2',
      user_id: 'oz',
      company_id: 'K',
      work_date: '2026-12-03',
      minutes: 45,
      note: 'biuro Z',
      source: 'manual',
      created_at: '2026-12-03',
    })
    const { GET } = await import('@/app/api/office/time/route')
    const res = await GET(req('/api/office/time?month=2026-12&view=report&office=Y'))
    const body = await res.json()
    expect(JSON.stringify(body.people)).not.toContain('oz')
    expect(JSON.stringify(body.staff)).not.toContain('oz')
    expect(JSON.stringify(body.people)).toContain('"d"')
  })
})
