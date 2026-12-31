import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'
import { autoAsEntries, clientProfitReport, parseDuration } from '@/lib/office/time-core'

// Billing Chaos i Product & Billing Challenge 22.12.2026: CH-T01–T03, BIL-01, BIL-02, BIL-06 po stronie serwera.
let me: Record<string, unknown> | null = null
let broken: string[] = []
let rpcError: string | null = null
let rpcCalls: { name: string; args: Record<string, unknown> }[] = []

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
      rpc: async (name: string, args: Record<string, unknown>) => {
        rpcCalls.push({ name, args })
        if (rpcError) return { data: null, error: { message: rpcError } }
        const segs = (args.p_segments ?? []) as { id: string; started_at: string; ended_at: string }[]
        return {
          data: segs.map(s => ({
            segment_id: s.id,
            credited: (Date.parse(s.ended_at) - Date.parse(s.started_at)) / 1000,
            duplicate: false,
          })),
          error: null,
        }
      },
      from: (table: string) => {
        const q = c.from(table) as Record<string, unknown>
        if (broken.includes(table))
          q.then = (res: (v: unknown) => void) => res({ data: null, error: { message: 'connection reset' } })
        return q
      },
    }
  },
}))

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method, body: body ? JSON.stringify(body) : undefined })

const cu = (company_id: string, user_id: string, role: string) => ({
  id: `${company_id}-${user_id}-${role}`,
  company_id,
  user_id,
  role,
  permissions: null,
})
const entry = (id: string, user_id: string, minutes: number, office_key = '') => ({
  id,
  user_id,
  company_id: 'K',
  work_date: '2026-11-10',
  minutes,
  source: 'manual',
  office_key,
  created_at: '2026-11-10',
})

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  broken = []
  rpcError = null
  rpcCalls = []
  store.companies = ['Y', 'Z', 'K'].map((id, i) => ({ id, name: id, nip: String(i), deleted_at: null }))
  store.users = ['oy', 'oz', 'd'].map(id => ({ id, role: 'accountant', email: `${id}@x.pl`, name: id }))
  store.company_users = [
    cu('Y', 'oy', 'company_owner'),
    cu('K', 'oy', 'accountant'),
    cu('Z', 'oz', 'company_owner'),
    cu('K', 'oz', 'accountant'),
  ]
  me = { id: 'oy', role: 'accountant', email: 'oy@x.pl', name: 'oy' }
})

const auto = () => import('@/app/api/office/time/auto/route')
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const seg = (n: number, secs: number, over = {}) => {
  const end = Math.floor(Date.now() / 1000) * 1000
  return {
    id: uuid(n),
    company_id: 'K',
    office: 'Y',
    started_at: new Date(end - secs * 1000).toISOString(),
    ended_at: new Date(end).toISOString(),
    ...over,
  }
}
const post = async (segments: unknown[], over = {}) =>
  (await auto()).POST(
    req('/api/office/time/auto', 'POST', {
      user_id: 'oy',
      sent_at: new Date().toISOString(),
      company_id: 'K',
      office: 'Y',
      segments,
      ...over,
    }),
  )

describe('zapis odcinków czasu', () => {
  it('T01: 60 s trafia do bazy z UUID, biurem i strefą Polski', async () => {
    const res = await post([seg(1, 60)])
    expect(res.status).toBe(200)
    expect((await res.json()).results).toEqual([{ id: uuid(1), status: 'saved', seconds: 60 }])
    expect(rpcCalls[0]).toMatchObject({
      name: 'office_time_segments_add',
      args: { p_user: 'oy', p_tz: 'Europe/Kyiv' },
    })
    expect((rpcCalls[0].args.p_segments as object[])[0]).toMatchObject({
      id: uuid(1),
      company_id: 'K',
      office_key: 'Y',
    })
  })

  it('T02–T04: za długi odcinek, obcy klient i superadmin – bez zapisu, odcinek jawnie odrzucony', async () => {
    for (const s of [seg(1, 181), seg(2, 60, { company_id: 'obca' }), seg(3, 60, { id: 'nie-uuid' })]) {
      const j = await (await post([s])).json()
      expect(j.results).toEqual([{ id: s.id, status: 'rejected' }])
    }
    me = { ...me!, role: 'super_admin' }
    expect((await (await post([seg(4, 60)])).json()).results[0].status).toBe('rejected')
    expect(rpcCalls).toEqual([])
  })

  it('T08: błąd zapisu albo odczytu uprawnień = 500 i żadnego potwierdzenia', async () => {
    rpcError = 'timeout'
    const res = await post([seg(1, 60)])
    expect(res.status).toBe(500)
    expect((await res.json()).results).toBeUndefined()
    rpcError = null
    broken = ['company_users']
    expect((await post([seg(1, 60)])).status).toBe(500)
  })

  it('zapis udany, sam odczyt sum nie – odcinek i tak jest potwierdzony', async () => {
    broken = ['office_time_auto']
    const res = await post([seg(1, 60)])
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ results: [{ status: 'saved' }], totals: null })
  })

  it('odcinki innego konta nie są przyjmowane', async () => {
    expect((await post([seg(1, 60)], { user_id: 'oz' })).status).toBe(409)
    expect(rpcCalls).toEqual([])
  })

  it('komputer z zegarem spieszącym o 2 h: godziny przesunięte do zegara serwera', async () => {
    const h2 = 2 * 3_600_000
    const s = seg(1, 60)
    const shifted = {
      ...s,
      started_at: new Date(Date.parse(s.started_at) + h2).toISOString(),
      ended_at: new Date(Date.parse(s.ended_at) + h2).toISOString(),
    }
    await post([shifted], { sent_at: new Date(Date.now() + h2).toISOString() })
    const saved = (rpcCalls[0].args.p_segments as { ended_at: string }[])[0]
    expect(Math.abs(Date.parse(saved.ended_at) - Date.now())).toBeLessThan(5000)
  })

  it('karta otwarta przed wdrożeniem ({ seconds }) dalej zapisuje czas', async () => {
    const res = await (
      await auto()
    ).POST(req('/api/office/time/auto', 'POST', { company_id: 'K', seconds: 60, office: 'Y' }))
    expect(res.status).toBe(200)
    expect(rpcCalls[0].args.p_segments).toHaveLength(1)
  })
})

describe('T07: błąd odczytu to nie zero', () => {
  it('licznik: błąd bazy = 500, a nie 0 sekund', async () => {
    for (const table of ['office_time_auto', 'company_users']) {
      broken = [table]
      const res = await (await auto()).GET(req('/api/office/time/auto?company_id=K&office=Y'))
      expect(res.status, table).toBe(500)
      expect((await res.json()).seconds).toBeUndefined()
    }
  })

  it('raport rentowności: brak czasu, opłat albo stawek z powodu błędu = 500', async () => {
    const { GET } = await import('@/app/api/office/time/route')
    for (const table of ['office_time_auto', 'office_client_settings', 'office_staff_rates']) {
      broken = [table]
      const res = await GET(req('/api/office/time?month=2026-11&view=report&office=Y'))
      expect(res.status, table).toBe(500)
    }
  })
})

describe('BIL-02: faktura biura liczy tylko czas tego biura', () => {
  const draft = async (office: string, user: string) => {
    me = { id: user, role: 'accountant', email: `${user}@x.pl`, name: user }
    const { GET } = await import('@/app/api/office/invoicing/draft/route')
    const res = await GET(req(`/api/office/invoicing/draft?office=${office}&client=K&month=2026-11`))
    expect(res.status).toBe(200)
    return res.json()
  }

  it('dwa biura, wspólny klient, 1 h i 2 h – każde widzi swoje', async () => {
    store.office_time_entries = [entry('1', 'oy', 60), entry('2', 'oz', 120)]
    expect((await draft('Y', 'oy')).extra_hours).toBe(1)
    expect((await draft('Z', 'oz')).extra_hours).toBe(2)
  })

  it('ta sama osoba w dwóch biurach: rozdziela zapisane biuro', async () => {
    store.company_users.push(cu('Z', 'oy', 'company_owner'))
    store.office_time_entries = [entry('1', 'oy', 60, 'Y'), entry('2', 'oy', 120, 'Z')]
    expect((await draft('Y', 'oy')).extra_hours).toBe(1)
    expect((await draft('Z', 'oy')).extra_hours).toBe(2)
  })

  it('dawny czas, którego nie da się przypisać, nie trafia na fakturę i jest pokazany osobno', async () => {
    store.company_users.push(cu('K', 'd', 'accountant'))
    store.office_time_entries = [entry('1', 'd', 45)]
    expect(await draft('Y', 'oy')).toMatchObject({ extra_hours: 0, unassigned_minutes: 45 })
    // gdy biuro Y ustawi tej osobie koszt godziny, wiadomo, że to jego pracownik
    store.office_staff_rates = [{ office_key: 'Y', user_id: 'd', hourly_cost: 50 }]
    expect(await draft('Y', 'oy')).toMatchObject({ extra_hours: 0.75, unassigned_minutes: 0 })
    expect(await draft('Z', 'oz')).toMatchObject({ extra_hours: 0, unassigned_minutes: 0 })
  })

  it('klient jednego biura: czas pracownika bez ustawionego kosztu liczy się jak dotąd', async () => {
    store.company_users = store.company_users.filter(r => r.user_id !== 'oz')
    store.company_users.push(cu('K', 'd', 'accountant'))
    store.office_time_entries = [entry('1', 'd', 60)]
    expect(await draft('Y', 'oy')).toMatchObject({ extra_hours: 1, unassigned_minutes: 0 })
  })

  it('błąd odczytu czasu zatrzymuje szkic, zamiast zaniżyć fakturę', async () => {
    broken = ['office_time_entries']
    const { GET } = await import('@/app/api/office/invoicing/draft/route')
    expect((await GET(req('/api/office/invoicing/draft?office=Y&client=K&month=2026-11'))).status).toBe(500)
  })

  it('raport biura Y nie pokazuje czasu zapisanego dla biura Z', async () => {
    store.office_time_entries = [entry('1', 'oy', 60, 'Y'), entry('2', 'oy', 120, 'Z')]
    const { GET } = await import('@/app/api/office/time/route')
    const j = await (await GET(req('/api/office/time?month=2026-11&view=report&office=Y'))).json()
    expect(j.clients.find((c: { company_id: string }) => c.company_id === 'K').minutes).toBe(60)
  })
})

describe('BIL-01 i BIL-06: minuty i ocena wyceny', () => {
  it('odrzuca 1:99, przyjmuje 1:59', () => {
    expect(parseDuration('1:99')).toBeNull()
    expect(parseDuration('1h 75min')).toBeNull()
    expect(parseDuration('1:59')).toBe(119)
  })

  it('22 dni po 29 s to 11 minut, a nie 0', () => {
    const rows = Array.from({ length: 22 }, (_, i) => ({
      user_id: 'd',
      company_id: 'K',
      work_date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      seconds: 29,
    }))
    expect(clientProfitReport(['K'], autoAsEntries(rows), { K: 500 }, { d: 60 })[0].minutes).toBe(11)
  })

  it('bez kosztu godziny nie ma marży ani „Dobrze wyceniony”; zła stawka zostaje zła', () => {
    const e = (minutes: number) => [{ user_id: 'd', company_id: 'K', work_date: '2026-11-01', minutes }]
    expect(clientProfitReport(['K'], e(37), { K: 500 }, {})[0]).toMatchObject({
      status: 'no_cost',
      margin: null,
      margin_pct: null,
      effective_rate: 810.81,
    })
    expect(clientProfitReport(['K'], e(37), { K: 500 }, { d: 100 })[0]).toMatchObject({
      status: 'ok',
      margin: 438.33,
      margin_pct: 87.67,
    })
    expect(clientProfitReport(['K'], e(720), { K: 500 }, {})[0].status).toBe('bad')
  })
})
