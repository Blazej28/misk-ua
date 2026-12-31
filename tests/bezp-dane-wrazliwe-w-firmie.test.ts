import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient, log } from './bezpieczenstwo/fakedb'
import { answersOr, seesAnswer } from '@/lib/ai-center/access'

/** Audyt danych (P6-01, P3-02, P5-01, P3-03, P2-03, P2-02): dane szczególne tylko dla osoby z pasującym dostępem. */
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/modules/server', async orig => ({
  ...(await orig<object>()),
  moduleDisabledMessage: async () => null,
}))

const P = '11111111-1111-4111-8111-111111111111'
const get = (url: string) => new NextRequest(new URL(url, 'https://x'))
const as = (id: string, role = 'client') => {
  me = { id, role, email: `${id}@x.pl`, name: id }
}
const member = (user_id: string, role: string, permissions: string[] | null = null) => ({
  id: `cu-${user_id}`,
  company_id: 'X',
  user_id,
  role,
  permissions,
})

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  log.length = 0
  store.companies = [{ id: 'X', name: 'Firma X', nip: '1', legal_form: 'jdg', tax_form: 'skala', deleted_at: null }]
  store.company_users = [
    member('own', 'company_owner'),
    member('adm', 'company_admin'),
    member('acc', 'accountant'),
    member('acc2', 'accountant', ['invoices', 'documents', 'ksef', 'finance']),
    member('fakt', 'invoicer'),
    member('pod', 'viewer'),
    member('not', 'invoicer', ['invoices', 'module:notary:view']),
    member('dok', 'invoicer', ['documents', 'finance']),
    member('kad', 'hr'),
    member('bud', 'invoicer', ['site_workers']),
  ]
  store.users = store.company_users.map(m => ({ id: m.user_id, name: m.user_id, email: `${m.user_id}@x.pl` }))
})

describe('P3-02 roczne zeznanie właściciela', () => {
  it.each(['dok', 'pod', 'fakt'])('%s dostaje 403', async id => {
    as(id)
    const { GET } = await import('@/app/api/pit-roczne/route')
    expect((await GET(get('/api/pit-roczne?company_id=X&year=2025'))).status).toBe(403)
  })
})

describe('P3-03 konta pracowników w zwrotach', () => {
  const account = async (id: string) => {
    as(id)
    store.expense_refund_payees = [
      { company_id: 'X', person_key: 'u:kad', name: 'Kadrowa', bank_account: '1'.repeat(26), email: null, phone: null },
      { company_id: 'X', person_key: 'u:dok', name: 'Dok', bank_account: '2'.repeat(26), email: null, phone: null },
    ]
    store.ksef_imported_invoices = ['kad', 'dok'].map(u => ({
      id: `f-${u}`,
      company_id: 'X',
      subject_type: 'Subject2',
      refund_status: 'to_refund',
      refund_to: `u:${u}`,
      gross_amount: 10,
      currency: 'PLN',
    }))
    const { GET } = await import('@/app/api/ksef/refunds/route')
    const j = await (await GET(get('/api/ksef/refunds?companyId=X&month=all'))).json()
    return Object.fromEntries(
      (j.groups as { key: string; payee: { bank_account: string | null; account_hidden?: boolean } }[]).map(g => [
        g.key,
        g.payee,
      ]),
    )
  }
  it('same „Dokumenty”: tylko własne konto', async () => {
    const p = await account('dok')
    expect(p['u:dok'].bank_account).toBe('2'.repeat(26))
    expect(p['u:kad']).toMatchObject({ bank_account: null, account_hidden: true })
  })
  it('właściciel i księgowa z bankiem widzą numer', async () => {
    expect((await account('own'))['u:kad'].bank_account).toBe('1'.repeat(26))
    expect((await account('acc'))['u:kad'].bank_account).toBe('1'.repeat(26))
  })
})

describe('P2-03 stawki z Kadr', () => {
  it('„Pracownicy na budowach” bez Kadr nie widzą stawki, Kadry widzą', async () => {
    store.attendance_workers = [
      {
        id: 'w1',
        company_id: 'X',
        first_name: 'A',
        last_name: 'B',
        active: true,
        hourly_rate: 45,
        contract_type: 'uop',
      },
    ]
    const { GET } = await import('@/app/api/site-workers/sources/route')
    const rate = async (id: string) => {
      as(id)
      const j = await (await GET(get('/api/site-workers/sources?company_id=X'))).json()
      return j.sources[0].hourly_rate
    }
    expect(await rate('bud')).toBeNull()
    expect(await rate('kad')).toBe(45)
    expect(await rate('own')).toBe(45)
  })
})

describe('P2-02 dokumenty do delegacji', () => {
  const refs = async (id: string) => {
    as(id)
    const base = {
      company_id: 'X',
      subject_type: 'Subject2',
      issue_date: '2026-10-05',
      gross_amount: 100,
      currency: 'PLN',
    }
    store.ksef_imported_invoices = [
      { ...base, id: 'obca', seller_name: 'Hotel Obcy', refund_to: null },
      { ...base, id: 'moja', seller_name: 'Hotel Mój', refund_to: `e:${P}` },
    ]
    store.documents = [{ id: 'umowa', company_id: 'X', original_file_name: 'hotel.pdf', created_at: '2026-10-05' }]
    const { GET } = await import('@/app/api/hr/trips/candidates/route')
    const r = await GET(
      get(`/api/hr/trips/candidates?companyId=X&start=2026-10-05&end=2026-10-06&q=hotel&person=e:${P}`),
    )
    return ((await r.json()).candidates as { ref_id: string }[]).map(c => c.ref_id).sort()
  }
  it('rola Kadry dostaje tylko zakupy tej osoby', async () => {
    expect(await refs('kad')).toEqual(['moja'])
  })
  it('właściciel dalej szuka we wszystkim', async () => {
    expect(await refs('own')).toEqual(['moja', 'obca', 'umowa'])
  })
})

describe('P5-01 Centrum AI bez Kadr i banku', () => {
  const l = { hr: new Set(['A']), bank: new Set(['A', 'B']) }
  it('pytania o Kadry i niejasne znikają, przekazane księgowej zostają', () => {
    expect(seesAnswer(l, { company_id: 'A', category: 'hr' })).toBe(true)
    expect(seesAnswer(l, { company_id: 'B', category: 'hr' })).toBe(false)
    expect(seesAnswer(l, { company_id: 'B', category: null })).toBe(false)
    expect(seesAnswer(l, { company_id: 'B', category: 'other' })).toBe(false)
    expect(seesAnswer(l, { company_id: 'B', category: 'other', forwarded_at: '2026' })).toBe(true)
    expect(seesAnswer(l, { company_id: 'B', category: 'bank' })).toBe(true)
    expect(seesAnswer(null, { company_id: 'B', category: 'hr' })).toBe(true)
    expect(answersOr(l, ['A'])).toBeNull()
    expect(answersOr(l, ['A', 'B'])).toBe(
      'company_id.in.("A"),and(company_id.in.("B"),category.in.(taxes,invoices,costs,documents,bank,app))',
    )
  })
  it('rozmowa WhatsApp: księgowa bez Kadr i banku nie otworzy, z pełnym dostępem tak', async () => {
    store.conversations = [
      { id: P, company_id: 'X', contact_phone: 'whatsapp:+48500', last_message_at: '2026-12-01', unread_count: 0 },
    ]
    store.whatsapp_messages = [{ id: 'm', conversation_id: P, company_id: 'X', body: 'pensja', direction: 'incoming' }]
    const list = await import('@/app/api/ai-center/conversations/route')
    const one = await import('@/app/api/ai-center/conversations/[id]/route')
    const msgs = await import('@/app/api/ai-center/messages/route')
    const open = async () => [
      (await (await list.GET(get('/api/ai-center/conversations'))).json()).conversations.length,
      (await one.GET(get('/x'), { params: Promise.resolve({ id: P }) })).status,
      (await msgs.GET(get(`/api/ai-center/messages?conversation_id=${P}`))).status,
    ]
    as('acc2', 'accountant')
    expect(await open()).toEqual([0, 403, 403])
    as('acc', 'accountant')
    expect(await open()).toEqual([1, 200, 200])
  })
})
