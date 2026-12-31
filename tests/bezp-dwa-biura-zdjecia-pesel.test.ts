import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeClient, fakeOpts, store } from './bezpieczenstwo/fakedb'

/** Audyt: P3-04 (dwa biura jednego klienta), P5-02 i P5-03 (zdjęcia faktur), T2-01 (PESEL w analizie plików). */
let me: Record<string, unknown> | null = null
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))

const as = (id: string, role = 'accountant') => (me = { id, role, email: `${id}@x.pl`, name: id })
const member = (user_id: string, company_id: string, role: string) => ({
  user_id,
  company_id,
  role,
  permissions: null,
  companies: { deleted_at: null },
  users: { id: user_id, name: user_id, email: `${user_id}@x.pl`, role: 'accountant' },
})
const post = (url: string, body: unknown) =>
  new NextRequest(`https://x${url}`, { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  fakeOpts.autoId = true
  // K = wspólny klient; Y i Z = firmy dwóch biur; „pracY” pracuje w biurze Y bez roli właściciela
  store.companies = ['K', 'Y', 'Z'].map(id => ({ id, name: id, nip: null, vat_payer: true, deleted_at: null }))
  store.company_users = [
    member('oy', 'Y', 'company_owner'),
    member('oy', 'K', 'accountant'),
    member('pracY', 'Y', 'employee'),
    member('pracY', 'K', 'accountant'),
    member('oz', 'Z', 'company_owner'),
    member('oz', 'K', 'accountant'),
  ]
  store.users = ['oy', 'pracY', 'oz'].map(id => ({ id, role: 'accountant' }))
})

describe('P3-04 dwa biura jednego klienta', () => {
  const mark = async (status: string | null) => {
    const { POST } = await import('@/app/api/office/board/route')
    return POST(post('/api/office/board', { action: 'mark', company_id: 'K', month: '2026-11', kind: 'zus', status }))
  }
  const zus = async () => {
    const { GET } = await import('@/app/api/office/board/route')
    const j = await (await GET(new NextRequest('https://x/api/office/board?month=2026-11'))).json()
    return j.companies.find((c: { id: string }) => c.id === 'K').cells.zus
  }
  it('status tablicy: każde biuro ma swój, a zespół jednego biura wspólny', async () => {
    as('oy')
    expect((await mark('done')).status).toBe(200)
    as('oz')
    expect((await zus()).manual).toBe(false)
    expect((await mark('in_progress')).status).toBe(200)
    expect((await zus()).state).toBe('in_progress')
    as('pracY')
    expect((await zus()).state).toBe('done')
    // pracownik poprawia ten sam wiersz, a nie dokłada drugiego
    expect((await mark('na')).status).toBe(200)
    as('oy')
    expect((await zus()).state).toBe('na')
    expect(store.office_status_marks).toHaveLength(2)
    expect((await mark(null)).status).toBe(200)
    expect((await zus()).manual).toBe(false)
    as('oz')
    expect((await zus()).state).toBe('in_progress')
  })
  it('opłata: drugie biuro nie nadpisuje i nie widzi cudzej kwoty', async () => {
    const { POST } = await import('@/app/api/office/time/route')
    const { GET } = await import('@/app/api/office/obligations/route')
    as('oy')
    expect((await POST(post('/api/office/time', { action: 'fee', company_id: 'K', monthly_fee: 500 }))).status).toBe(
      200,
    )
    as('oz')
    expect((await POST(post('/api/office/time', { action: 'fee', company_id: 'K', monthly_fee: 900 }))).status).toBe(
      200,
    )
    expect(store.office_client_settings.map(r => [r.office_key, r.monthly_fee])).toEqual([
      ['Y', 500],
      ['Z', 900],
    ])
    const j = await (await GET(new NextRequest('https://x/api/office/obligations?month=2026-11'))).json()
    expect(j.companies.find((c: { id: string }) => c.id === 'K').settings.office_key).toBe('Z')
  })
  it('zadanie dodane przez jedno biuro: drugie go nie usunie, zespół tak', async () => {
    const { POST } = await import('@/app/api/office/moj-dzien/route')
    store.office_tasks = [{ id: 't1', company_id: 'K', assignee_id: 'oy', created_by: 'oy', title: 'x', done_at: null }]
    as('oz')
    expect((await POST(post('/api/office/moj-dzien', { action: 'delete', id: 't1' }))).status).toBe(404)
    as('pracY')
    expect((await POST(post('/api/office/moj-dzien', { action: 'done', id: 't1' }))).status).toBe(200)
  })
  it('„Mój dzień” nie pokazuje zadań drugiego biura', async () => {
    const { myDay } = await import('@/lib/moj-dzien/server')
    store.office_tasks = [
      { id: 't1', company_id: 'K', assignee_id: 'oy', created_by: 'oy', title: 'Tajne biura Y', done_at: null },
      { id: 't2', company_id: 'K', assignee_id: 'oz', created_by: 'oz', title: 'Moje', done_at: null },
    ]
    const text = JSON.stringify(await myDay('oz', ['K', 'Z']))
    expect(text).toContain('Moje')
    expect(text).not.toContain('Tajne')
  })
})

describe('P5-02 i P5-03 zdjęcia faktur', () => {
  const approve = async (kind: string) => {
    const { POST } = await import('@/app/api/documents/photo-invoices/approve/route')
    return POST(post('/api/documents/photo-invoices/approve', { companyId: 'K', kind, ids: ['d1'] }))
  }
  it('Fakturzysta zatwierdza sprzedaż, ale nie koszty', async () => {
    store.company_users.push(member('fakt', 'K', 'invoicer'))
    as('fakt', 'client')
    expect((await approve('cost')).status).toBe(403)
    expect((await approve('sales')).status).not.toBe(403)
  })
  it('plik wgrany przez Pracownika nie wystawia faktury sam', async () => {
    const { uploaderMayInvoice } = await import('@/lib/documents/photo-review')
    store.company_users.push(member('prac', 'K', 'employee'), member('wl', 'K', 'company_owner'))
    store.users.push({ id: 'prac', role: 'client' }, { id: 'wl', role: 'client' })
    expect(await uploaderMayInvoice({ company_id: 'K', uploaded_by: 'prac' })).toBe(false)
    expect(await uploaderMayInvoice({ company_id: 'K', uploaded_by: 'usuniety' })).toBe(false)
    expect(await uploaderMayInvoice({ company_id: 'K', uploaded_by: 'wl' })).toBe(true)
    expect(await uploaderMayInvoice({ company_id: 'K', uploaded_by: null })).toBe(true)
  })
})

describe('T2-01 PESEL nie idzie do modelu', () => {
  it('ukrywa PESEL w próbce, etykietach i początku bloku, zostawia resztę', async () => {
    const { maskBriefs } = await import('@/lib/file-analysis/plan-ai')
    const [b] = maskBriefs([
      {
        columns: [
          { name: 'Osoba', type: 'text' },
          { name: 'Nr PESEL', type: 'number' },
          { name: 'Kwota', type: 'number' },
        ],
        sample: [
          ['Jan 44051401359', 2070803628, 1200.5],
          ['Anna', '44051401359', null],
        ],
        labels: [{ col: 'Osoba', top: [['Jan 44051401359', 3]] }],
        blockStart: { col: 'Osoba', value: '44051401359', count: 2 },
      } as never,
    ])
    const text = JSON.stringify(b)
    expect(text).not.toContain('44051401359')
    expect(text).not.toContain('2070803628')
    expect(b.sample[0][2]).toBe(1200.5)
    expect(text).toContain('Anna')
  })
})
