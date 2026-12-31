import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'
import { needsApproval, parseApproval, pendingTime } from '@/lib/office/time-approvals-core'

// Product & Billing 22.12.2026, BIL-06: czas z licznika trafia na fakturę dopiero po zatwierdzeniu.
let me: Record<string, unknown> | null = null
let broken: string[] = []
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => {
    const c = fakeClient()
    return {
      ...c,
      from: (table: string) => {
        const q = c.from(table) as Record<string, unknown>
        if (broken.includes(table))
          q.then = (res: (v: unknown) => void) => res({ data: null, error: { message: 'connection reset' } })
        return q
      },
    }
  },
}))

const req = (url: string, body?: unknown) =>
  new NextRequest(new URL(url, 'https://x'), {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  })
const cu = (company_id: string, user_id: string, role: string) => ({
  id: `${company_id}-${user_id}`,
  company_id,
  user_id,
  role,
  permissions: null,
})
const login = (id: string) => (me = { id, role: 'accountant', email: `${id}@x.pl`, name: id })
const auto = (user_id: string, seconds: number, office_key: string) => ({
  user_id,
  company_id: 'K',
  work_date: '2026-11-10',
  seconds,
  office_key,
})

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  broken = []
  store.companies = ['Y', 'Z', 'K'].map((id, i) => ({ id, name: id, nip: `70100000${i}0`, deleted_at: null }))
  store.users = ['oy', 'oz'].map(id => ({ id, role: 'accountant', email: `${id}@x.pl`, name: id }))
  store.company_users = [
    cu('Y', 'oy', 'company_owner'),
    cu('K', 'oy', 'accountant'),
    cu('Z', 'oz', 'company_owner'),
    cu('K', 'oz', 'accountant'),
  ]
  // 3 h 20 min biura Y i 2 h biura Z przy tym samym kliencie
  store.office_time_auto = [auto('oy', 12_000, 'Y'), auto('oz', 7_200, 'Z')]
  login('oy')
})

const time = async (body: Record<string, unknown>) =>
  (await import('@/app/api/office/time/route')).POST(
    req('/api/office/time', { company_id: 'K', month: '2026-11', office: 'Y', ...body }),
  )
const get = async (q: string) => (await import('@/app/api/office/time/route')).GET(req(`/api/office/time?${q}`))
const draft = async (office = 'Y') =>
  (await import('@/app/api/office/invoicing/draft/route')).GET(
    req(`/api/office/invoicing/draft?office=${office}&client=K&month=2026-11`),
  )

describe('zatwierdzanie czasu z licznika', () => {
  it('bez zatwierdzenia czasu nie ma na fakturze, po zatwierdzeniu jest w kwadransach', async () => {
    const before = await (await draft()).json()
    expect(before).toMatchObject({ auto_minutes: 200, approved_minutes: 0, approval_pending: true })
    expect(before.items.some((i: { origin: string }) => i.origin === 'program_time')).toBe(false)

    expect((await time({ action: 'approve', duration: '3:20' })).status).toBe(200)
    const after = await (await draft()).json()
    expect(after).toMatchObject({ approved_minutes: 200, approval_pending: false })
    expect(after.items).toContainEqual(
      expect.objectContaining({ origin: 'program_time', quantity: '3.5', unit: 'godz.', unit_price: '' }),
    )
  })

  it('biuro widzi i zatwierdza tylko swój czas przy wspólnym kliencie', async () => {
    const v = await (await get('view=approval&client=K&month=2026-11&office=Y')).json()
    expect(v).toMatchObject({ tracked_minutes: 200, people: [{ name: 'oy', minutes: 200 }], approval: null })
    await time({ action: 'approve', duration: '200' })
    login('oz')
    expect(await (await draft('Z')).json()).toMatchObject({ approved_minutes: 0, auto_minutes: 120 })
  })

  it('nie da się zatwierdzić więcej, niż policzył licznik; zero znaczy „nie fakturuję”', async () => {
    expect((await time({ action: 'approve', duration: '3:21' })).status).toBe(400)
    expect((await time({ action: 'approve', duration: 'dużo' })).status).toBe(400)
    expect((await time({ action: 'approve', duration: '1:00', month: '2099-01' })).status).toBe(400)
    expect(store.office_time_approvals ?? []).toEqual([])
    expect((await time({ action: 'approve', duration: '0' })).status).toBe(200)
    expect(await (await draft()).json()).toMatchObject({ approved_minutes: 0, approval_pending: false })
  })

  it('pracownik biura, obce biuro i obcy klient: 403, bez zapisu', async () => {
    store.users.push({ id: 'p', role: 'accountant', email: 'p@x.pl', name: 'p' })
    store.company_users.push(cu('K', 'p', 'accountant'))
    login('p')
    expect((await time({ action: 'approve', duration: '1:00' })).status).toBe(403)
    expect((await get('view=approval&client=K&month=2026-11&office=Y')).status).toBe(403)
    login('oy')
    expect((await time({ action: 'approve', duration: '1:00', company_id: 'Z' })).status).toBe(403)
    expect((await time({ action: 'approve', duration: '1:00', company_id: 'Y' })).status).toBe(403)
    expect(store.office_time_approvals ?? []).toEqual([])
  })

  it('cofnięcie usuwa zatwierdzenie; błąd odczytu zatrzymuje szkic, zamiast zgubić godziny', async () => {
    await time({ action: 'approve', duration: '1:00' })
    expect((await time({ action: 'unapprove' })).status).toBe(200)
    expect(store.office_time_approvals).toEqual([])
    broken = ['office_time_approvals']
    expect((await draft()).status).toBe(500)
  })
})

describe('raport rentowności', () => {
  const report = async () => {
    const res = await get('view=report&month=2026-11&office=Y')
    expect(res.status).toBe(200)
    return res.json()
  }
  const row = (j: { clients: { company_id: string }[] }) => j.clients.find(c => c.company_id === 'K')
  const sale = (over: Record<string, unknown>) => ({
    id: 'F',
    company_id: 'Y',
    status: 'issued',
    kind: 'VAT',
    number: 'FV/1',
    net_pln: 600,
    sale_date: '2026-11-30',
    issue_date: '2026-12-01',
    buyer_nip: '7010000020',
    corrected_invoice_id: null,
    service_client_id: 'K',
    service_months: ['2026-11'],
    ...over,
  })

  beforeEach(() => {
    store.office_client_settings = [{ company_id: 'K', monthly_fee: 900 }]
    store.office_staff_rates = [{ office_key: 'Y', user_id: 'oy', hourly_cost: 60 }]
  })

  it('marża z wystawionych faktur biura, razem z korektą; szkice, anulowane i cudze faktury się nie liczą', async () => {
    store.sales_invoices = [
      sale({}),
      sale({
        id: 'C',
        kind: 'KOR',
        net_pln: -100,
        corrected_invoice_id: 'F',
        service_client_id: null,
        service_months: null,
      }),
      sale({ id: 'S', status: 'draft', net_pln: 1000 }),
      sale({ id: 'A', status: 'cancelled', net_pln: 1000 }),
      sale({ id: 'P', kind: 'PRO', net_pln: 1000 }),
      sale({ id: 'O', company_id: 'Z', net_pln: 1000 }),
    ]
    const j = await report()
    // 500 zł przychodu − 3 h 20 min × 60 zł
    expect(row(j)).toMatchObject({ fee: 900, invoiced: 500, revenue: 500, revenue_source: 'invoices', margin: 300 })
    expect(j.total).toMatchObject({ fee: 900, invoiced: 500, revenue: 500 })
  })

  it('bez faktury marża z opłaty miesięcznej, oznaczona', async () => {
    expect(row(await report())).toMatchObject({ invoiced: null, revenue: 900, revenue_source: 'fee', margin: 700 })
  })

  it('błąd odczytu faktur = 500, a nie marża z opłaty', async () => {
    broken = ['sales_invoices']
    expect((await get('view=report&month=2026-11&office=Y')).status).toBe(500)
  })
})

describe('czyste funkcje', () => {
  it('parseApproval: suma miesiąca ponad dobę i zero', () => {
    expect(parseApproval('100:30')).toBe(6030)
    expect(parseApproval('0')).toBe(0)
    expect(parseApproval('0:00')).toBe(0)
    expect(parseApproval('')).toBeNull()
    expect(parseApproval('1:99')).toBeNull()
    expect(parseApproval('800:00')).toBeNull()
  })

  it('licznik, który urósł po zatwierdzeniu, trzeba zatwierdzić ponownie; kilka minut nie', () => {
    expect(needsApproval(0)).toBe(false)
    expect(needsApproval(10)).toBe(true)
    expect(needsApproval(204, { tracked_minutes: 200 })).toBe(false)
    expect(needsApproval(205, { tracked_minutes: 200 })).toBe(true)
  })

  it('pendingTime: tylko miesiące z niezatwierdzonym czasem', () => {
    const a = { company_id: 'K', month: '2026-10', minutes: 0, tracked_minutes: 60, approved_at: '' }
    expect(pendingTime(['2026-09', '2026-10', '2026-11'], { '2026-10': 3600, '2026-11': 1800 }, [a])).toEqual([
      { month: '2026-11', minutes: 30 },
    ])
  })
})
