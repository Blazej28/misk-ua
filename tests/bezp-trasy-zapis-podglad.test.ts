import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

// Audyt tras 30.12: trasy zmieniające dane, w których strażnik nie sprawdzał prawa zapisu
// (rola „Tylko podgląd” z zaznaczonym uprawnieniem, zawieszone biuro, konto spoza biura).
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    ...fakeClient(),
    storage: { from: () => ({ download: async () => ({ data: new Blob(['x']), error: null }) }) },
  }),
}))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))

const A = '00000000-0000-4000-8000-00000000000a'
const OFFICE = '00000000-0000-4000-8000-00000000000b'
const ROW = '00000000-0000-4000-8000-000000000001'

const req = (url: string, method: string, body: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method, body: JSON.stringify(body) })
const as = (id: string, role = 'client') => {
  me = { id, role, email: `${id}@x.pl`, name: id }
}
const member = (company: string, user: string, role: string, permissions: string[] | null = null) =>
  store.company_users.push({
    id: `${company}-${user}-${role}`,
    company_id: company,
    user_id: user,
    role,
    permissions,
    companies: { deleted_at: null },
    users: { id: user, name: user, email: `${user}@x.pl` },
  })

/** Biuro osoby `ks` jest zawieszone: w firmie klienta A wolno jej tylko oglądać. */
const suspendOffice = () => {
  member(A, 'ks', 'accountant')
  member(OFFICE, 'ks', 'company_owner')
  store.office_commission_offices = [{ company_id: OFFICE, suspended_at: '2026-12-01T00:00:00Z' }]
}

beforeEach(() => {
  vi.resetModules()
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [
    { id: A, name: 'Firma A', nip: '1111111111', deleted_at: null },
    { id: OFFICE, name: 'Biuro', nip: '2222222222', deleted_at: null },
  ]
  store.users = []
  store.company_users = []
})

describe('Badania sprzętu', () => {
  it('„Tylko podgląd” z zaznaczoną Flotą nie dodaje ani nie zmienia badań', async () => {
    member(A, 'v', 'viewer', ['fleet'])
    as('v')
    const { POST, PATCH } = await import('@/app/api/badania-sprzetu/route')
    expect((await POST(req('/api/badania-sprzetu', 'POST', { company_id: A }))).status).toBe(403)
    expect((await PATCH(req('/api/badania-sprzetu', 'PATCH', { company_id: A, id: ROW }))).status).toBe(403)
  })
  it('osoba z prawem zapisu przechodzi dalej (błąd danych, nie dostępu)', async () => {
    member(A, 'own', 'company_owner')
    as('own')
    const { POST } = await import('@/app/api/badania-sprzetu/route')
    expect((await POST(req('/api/badania-sprzetu', 'POST', { company_id: A }))).status).toBe(400)
  })
})

describe('Maile z adresu MiSK', () => {
  beforeEach(() => {
    store.email_inbound_log = [{ id: ROW, company_id: A, handled_status: null }]
  })
  const call = async (action: string) => {
    const { POST } = await import('@/app/api/documents/email-inbox/action/route')
    return POST(req('/api/documents/email-inbox/action', 'POST', { companyId: A, logId: ROW, action }))
  }
  it('„Tylko podgląd” z Dokumentami nie oznacza ani nie usuwa maili', async () => {
    member(A, 'v', 'viewer', ['documents'])
    as('v')
    expect((await call('done')).status).toBe(403)
    expect((await call('delete')).status).toBe(403)
    expect(store.email_inbound_log).toEqual([{ id: ROW, company_id: A, handled_status: null }])
  })
  it('dostęp do skrzynki nadany osobie z „Tylko podgląd” pozwala czytać, nie zmieniać', async () => {
    member(A, 'v', 'viewer', ['documents'])
    store.mail_misk_inbox_access = [{ company_id: A, user_id: 'v', allowed: true }]
    as('v')
    expect((await call('done')).status).toBe(403)
    const { requireMiskInbox } = await import('@/lib/mail/misk-inbox')
    expect((await requireMiskInbox(A)).error).toBeUndefined()
  })
  it('księgowa zawieszonego biura nie zmienia maili klienta', async () => {
    suspendOffice()
    as('ks', 'accountant')
    expect((await call('done')).status).toBe(403)
  })
  it('właściciel oznacza mail jako załatwiony', async () => {
    member(A, 'own', 'company_owner')
    as('own')
    expect((await call('done')).status).toBe(200)
  })
})

describe('Listy godzin', () => {
  const G = '00000000-0000-4000-8000-0000000000c1'
  beforeEach(() => {
    store.hr_timesheets = [{ id: ROW, company_id: A, group_id: G, period: '2026-12', status: 'submitted', rows: [] }]
    store.hr_work_groups = [{ id: G, company_id: A, name: 'Brygada', leader_user_ids: ['br'], worker_ids: [] }]
  })
  const step = async (action: string, extra: object = {}) => {
    const { POST } = await import('@/app/api/hr/timesheets/lists/[id]/route')
    return POST(req(`/api/hr/timesheets/lists/${ROW}`, 'POST', { action, ...extra }), {
      params: Promise.resolve({ id: ROW }),
    })
  }
  it('„Tylko podgląd” z zaznaczonymi Kadrami nie zwraca ani nie przyjmuje list', async () => {
    // atrapa bazy nie zna `contains`, więc brak grup = osoba nie jest brygadzistą
    store.hr_work_groups = []
    member(A, 'v', 'viewer', ['hr'])
    as('v')
    expect((await step('return', { note: 'popraw' })).status).toBe(403)
    expect(store.hr_timesheets[0].status).toBe('submitted')
  })
  it('Kadry z prawem zapisu zwracają listę', async () => {
    member(A, 'k', 'hr')
    as('k')
    expect((await step('return', { note: 'popraw' })).status).toBe(200)
    expect(store.hr_timesheets[0].status).toBe('returned')
  })
  it('brygadzista z rolą Pracownik nadal cofa swoją listę', async () => {
    member(A, 'br', 'employee')
    as('br')
    expect((await step('withdraw')).status).toBe(200)
    expect(store.hr_timesheets[0].status).toBe('draft')
  })
})

describe('Limity firmy', () => {
  const put = async () => {
    const { PUT } = await import('@/app/api/companies/[id]/limits/route')
    return PUT(req(`/api/companies/${A}/limits`, 'PUT', { settings: {} }), { params: Promise.resolve({ id: A }) })
  }
  it('księgowa zawieszonego biura nie zmienia progów klienta', async () => {
    suspendOffice()
    as('ks', 'accountant')
    expect((await put()).status).toBe(403)
  })
  it('właściciel firmy zmienia progi', async () => {
    member(A, 'own', 'company_owner')
    as('own')
    expect((await put()).status).toBe(200)
  })
})

describe('Panel biura po zawieszeniu', () => {
  beforeEach(suspendOffice)
  it('nie oznacza statusów klienta na Tablicy', async () => {
    as('ks', 'accountant')
    const { POST } = await import('@/app/api/office/board/route')
    const kind = 'vat'
    const r = await POST(
      req('/api/office/board', 'POST', { action: 'mark', company_id: A, month: '2026-11', kind, status: 'done' }),
    )
    expect(r.status).toBe(403)
    expect(store.office_status_marks ?? []).toHaveLength(0)
  })
  it('nie odpowiada na pytania klienta i nie ocenia odpowiedzi MiSKi', async () => {
    as('ks', 'accountant')
    store.ai_assistant_answers = [
      {
        id: ROW,
        company_id: A,
        question: 'Czy?',
        answer: 'Tak',
        forwarded_at: '2026-12-01',
        accountant_replied_at: null,
      },
    ]
    const q = await import('@/app/api/ai-center/questions/route')
    expect((await q.POST(req('/api/ai-center/questions', 'POST', { id: ROW, reply: 'Tak, można' }))).status).toBe(404)
    const w = await import('@/app/api/ai-center/weryfikacja/route')
    const r = await w.POST(req('/api/ai-center/weryfikacja', 'POST', { id: ROW, status: 'correct' }))
    expect(r.status).toBe(404)
    expect(store.ai_assistant_answers[0].accountant_replied_at).toBeNull()
  })
  it('nie pisze z numeru aplikacji w rozmowie klienta', async () => {
    as('ks', 'accountant')
    store.conversations = [{ id: ROW, company_id: A, contact_phone: '+48500100200' }]
    const { POST } = await import('@/app/api/ai-center/messages/route')
    const r = await POST(req('/api/ai-center/messages', 'POST', { conversation_id: ROW, body: 'Dzień dobry' }))
    expect(r.status).toBe(403)
  })
  it('nie wysyła komunikatu do klientów', async () => {
    as('ks', 'accountant')
    const fd = new FormData()
    fd.set('subject', 'Temat')
    fd.set('body', 'Treść')
    fd.set('companyIds', JSON.stringify([A]))
    fd.set('roles', JSON.stringify(['company_owner']))
    fd.set('dryRun', 'true')
    const { POST } = await import('@/app/api/office/broadcast/route')
    const r = await POST(new NextRequest('https://x/api/office/broadcast', { method: 'POST', body: fd }))
    expect(r.status).toBe(403)
  })
})

describe('Mój dzień', () => {
  const add = async (assignee_id: string) => {
    const { POST } = await import('@/app/api/office/moj-dzien/route')
    return POST(req('/api/office/moj-dzien', 'POST', { action: 'add', title: 'Zadzwoń', assignee_id }))
  }
  it('zadanie tylko dla osoby z biura, nie dla obcego konta', async () => {
    member(A, 'ks', 'accountant')
    member(A, 'ks2', 'accountant')
    member(OFFICE, 'obcy', 'accountant')
    as('ks', 'accountant')
    expect((await add('obcy')).status).toBe(400)
    expect(store.office_tasks ?? []).toHaveLength(0)
    expect((await add('ks2')).status).toBe(200)
    expect((await add('ks')).status).toBe(200)
  })
})

describe('Kolejka akceptacji AI', () => {
  const post = async () => {
    const { POST } = await import('@/app/api/ai-approval-queue/route')
    return POST(req('/api/ai-approval-queue', 'POST', { interactionId: ROW, action: 'reject' }))
  }
  beforeEach(() => {
    store.ai_interactions = [
      { id: ROW, company_id: A, customer_message: 'Pytanie', status: 'pending_accountant_approval' },
    ]
  })
  it('konto biura z rolą Kadry w firmie nie zatwierdza odpowiedzi (nie widzi też listy)', async () => {
    member(A, 'k', 'hr')
    as('k', 'accountant')
    expect((await post()).status).toBe(403)
    expect(store.ai_interactions[0].status).toBe('pending_accountant_approval')
  })
  it('księgowa firmy przechodzi dalej', async () => {
    member(A, 'ks', 'accountant')
    as('ks', 'accountant')
    expect((await post()).status).not.toBe(403)
  })
})

describe('Pieczątka na umowie z Kadr', () => {
  const post = async () => {
    const { POST } = await import('@/app/api/stamps/apply/route')
    return POST(req('/api/stamps/apply', 'POST', { source: { kind: 'hr_document', id: ROW }, placements: [] }))
  }
  beforeEach(() => {
    store.attendance_worker_documents = [
      { id: ROW, company_id: A, worker_id: 'w', storage_path: 'hr/x.pdf', name: 'umowa.pdf' },
    ]
  })
  it('„Tylko podgląd” z Kadrami nie dodaje ostemplowanej umowy', async () => {
    member(A, 'v', 'viewer', ['hr'])
    as('v')
    expect((await post()).status).toBe(403)
  })
  it('Kadry z prawem zapisu przechodzą dalej', async () => {
    member(A, 'k', 'hr')
    as('k')
    expect((await post()).status).not.toBe(403)
  })
})

// Audyt 30.12, domknięcie: trasy Panelu biura, które nie dotyczą jednej firmy, omijały blokadę zawieszonego biura.
describe('Zawieszone biuro w Panelu biura tylko przegląda', () => {
  const T0 = new Date().toISOString()
  const saved = () => JSON.parse(JSON.stringify(Object.entries(store).filter(([, rows]) => rows.length)))
  const calls: Record<string, () => Promise<Response>> = {
    'nowy klient': async () =>
      (await import('@/app/api/przeniesienie/klient/route')).POST(
        req('/api/przeniesienie/klient', 'POST', { nip: '5260250274', name: 'Nowa' }),
      ),
    'Mój dzień': async () =>
      (await import('@/app/api/office/moj-dzien/route')).POST(
        req('/api/office/moj-dzien', 'POST', { action: 'add', title: 'Zadzwoń' }),
      ),
    'AML – szkolenie biura': async () =>
      (await import('@/app/api/office/aml/route')).POST(
        req('/api/office/aml', 'POST', { office: OFFICE, action: 'add_training', training: {} }),
      ),
    'AML – karta klienta': async () =>
      (await import('@/app/api/office/aml/card/route')).PUT(
        req('/api/office/aml/card', 'PUT', { company_id: A, persons: [] }),
      ),
    'czas pracy – spotkanie': async () =>
      (await import('@/app/api/office/time/route')).POST(
        req('/api/office/time', 'POST', { action: 'add', company_id: A, work_date: '2026-12-01', duration: '1:00' }),
      ),
    'czas pracy – próg stawki': async () =>
      (await import('@/app/api/office/time/route')).POST(
        req('/api/office/time', 'POST', { action: 'min_rate', value: 100 }),
      ),
  }

  for (const [name, call] of Object.entries(calls)) {
    it(`${name}: 403 z wyjaśnieniem i nic nie zapisane`, async () => {
      suspendOffice()
      as('ks', 'accountant')
      const before = saved()
      const res = await call()
      expect(res.status).toBe(403)
      expect((await res.json()).error).toMatch(/Biuro jest zawieszone/)
      expect(saved()).toEqual(before)
    })
    it(`${name}: biuro niezawieszone nie dostaje tej odmowy`, async () => {
      suspendOffice()
      store.office_commission_offices = []
      as('ks', 'accountant')
      const body = await (await call()).json().catch(() => ({}))
      expect(String(body.error ?? '')).not.toMatch(/zawieszone/)
    })
  }

  it('księgowa zatrudniona w zawieszonym biurze (nie Właściciel) nie zapisuje w dokumentacji AML biura', async () => {
    member(A, 'ks2', 'accountant')
    member(OFFICE, 'ks2', 'accountant')
    store.office_commission_offices = [{ company_id: OFFICE, suspended_at: '2026-12-01T00:00:00Z' }]
    as('ks2', 'accountant')
    expect((await calls['AML – szkolenie biura']()).status).toBe(403)
  })

  it('licznik czasu: nie liczy, a zaległe odcinki odrzuca zamiast trzymać w przeglądarce', async () => {
    suspendOffice()
    as('ks', 'accountant')
    const { GET, POST } = await import('@/app/api/office/time/auto/route')
    const get = await GET(new NextRequest(`https://x/api/office/time/auto?company_id=${A}&office=${OFFICE}`))
    expect(await get.json()).toEqual({ track: false })
    const segment = {
      id: ROW,
      company_id: A,
      office: OFFICE,
      started_at: new Date(Date.now() - 60_000).toISOString(),
      ended_at: T0,
    }
    const res = await POST(
      req('/api/office/time/auto', 'POST', {
        user_id: 'ks',
        sent_at: new Date().toISOString(),
        company_id: A,
        office: OFFICE,
        segments: [segment],
      }),
    )
    expect(await res.json()).toMatchObject({ track: false, results: [{ id: ROW, status: 'rejected' }] })
  })
})

describe('Składki i podatki klientów: opiekun klienta', () => {
  const save = async (patch: object) => {
    const { POST } = await import('@/app/api/office/obligations/route')
    return POST(req('/api/office/obligations', 'POST', { action: 'settings', company_ids: [A], patch }))
  }
  beforeEach(() => {
    member(A, 'ks', 'accountant')
    member(A, 'ks2', 'accountant')
    member(OFFICE, 'obcy', 'accountant')
    as('ks', 'accountant')
  })
  it('osoba spoza biura nie zostaje opiekunem (dostawałaby powiadomienia klienta)', async () => {
    expect((await save({ accountant_user_id: 'obcy' })).status).toBe(400)
    expect((await save({ hr_user_id: 'obcy' })).status).toBe(400)
    expect(store.office_client_settings ?? []).toHaveLength(0)
  })
  it('osoba z biura i ja sam(a) – tak', async () => {
    expect((await save({ accountant_user_id: 'ks2', hr_user_id: 'ks' })).status).toBe(200)
  })
  it('dotychczasowy opiekun, który odszedł, nie blokuje zapisu przypomnień', async () => {
    store.office_client_settings = [{ company_id: A, accountant_user_id: 'odszedl', hr_user_id: null }]
    expect((await save({ accountant_user_id: 'odszedl', hr_user_id: null, tax_reminder_days: 3 })).status).toBe(200)
    expect((await save({ accountant_user_id: 'odszedl', hr_user_id: 'obcy' })).status).toBe(400)
  })
})
