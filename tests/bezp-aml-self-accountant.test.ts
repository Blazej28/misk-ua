import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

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

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [
    { id: 'X', name: 'Klient X', nip: '1111111111', legal_form: 'jdg', deleted_at: null, is_demo: false },
  ]
  store.users = [
    { id: 'own', role: 'client', email: 'own@x.pl', name: 'Właściciel X' },
    { id: 'acc', role: 'accountant', email: 'acc@biuro.pl', name: 'Księgowa biura' },
  ]
  store.company_users = [
    { id: 'cu1', company_id: 'X', user_id: 'own', role: 'company_owner', permissions: null },
    { id: 'cu2', company_id: 'X', user_id: 'acc', role: 'accountant', permissions: null },
  ]
  // dokumentacja AML biura księgowej (poufna wobec klienta – art. 54 ustawy AML)
  store.aml_client_cards = [
    {
      company_id: 'X',
      office_key: 'user:acc',
      risk_level: 'high',
      notes: 'PODEJRZENIE: obrót gotówką',
      risk_override_reason: 'zgłoszenie do GIIF',
    },
  ]
  store.aml_tx_reviews = [
    {
      company_id: 'X',
      office_key: 'user:acc',
      item_key: 'tx1',
      decision: 'suspicious',
      note: 'przelew 200k bez uzasadnienia',
    },
  ]
  store.aml_events = [
    {
      id: 'e1',
      office_key: 'user:acc',
      company_id: 'X',
      action: 'report_created',
      details: { status: 'sent' },
      user_id: 'acc',
      created_at: '2026-12-01',
    },
  ]
  store.aml_persons = []
})

describe('właściciel z rolą Księgowa nie widzi dokumentacji AML ani kosztów biura', () => {
  it('przed: właściciel nie ma dostępu do karty AML (403)', async () => {
    me = { id: 'own', role: 'client', email: 'own@x.pl', name: 'Właściciel X' }
    const { GET } = await import('@/app/api/office/aml/card/route')
    const res = await GET(req('/api/office/aml/card?company=X'))
    expect(res.status).toBe(403)
  })
  it('po self-accountant: karta AML biura nadal niedostępna (403)', async () => {
    me = { id: 'own', role: 'client', email: 'own@x.pl', name: 'Właściciel X' }
    const sa = await import('@/app/api/team/self-accountant/route')
    const r1 = await sa.POST(req('/api/team/self-accountant', 'POST', { companyId: 'X' }))
    expect(r1.status).toBe(200)
    const { GET } = await import('@/app/api/office/aml/card/route')
    const res = await GET(req('/api/office/aml/card?company=X'))
    expect(res.status).toBe(403)
    const t = await import('@/app/api/office/aml/transactions/route')
    const r2 = await t.GET(req('/api/office/aml/transactions?company=X'))
    expect(JSON.stringify(await r2.json())).not.toContain('przelew 200k')
  })

  it('po self-accountant: raport czasu bez kosztu godziny pracownika biura', async () => {
    store.office_time_entries = [
      {
        id: 't1',
        user_id: 'acc',
        company_id: 'X',
        work_date: '2026-12-02',
        started_at: null,
        ended_at: null,
        minutes: 120,
        note: 'analiza',
        source: 'manual',
        created_at: '2026-12-02',
      },
    ]
    store.office_staff_rates = [{ user_id: 'acc', hourly_cost: 85 }]
    me = { id: 'own', role: 'client', email: 'own@x.pl', name: 'Właściciel X' }
    const sa = await import('@/app/api/team/self-accountant/route')
    await sa.POST(req('/api/team/self-accountant', 'POST', { companyId: 'X' }))
    const { GET } = await import('@/app/api/office/time/route')
    const res = await GET(req('/api/office/time?month=2026-12&view=report'))
    expect(JSON.stringify(await res.json())).not.toContain('85')
  })
})

describe('prawdziwa księgowa klienta zachowuje dostęp', () => {
  it('księgowa biura widzi kartę AML klienta', async () => {
    me = { id: 'acc', role: 'accountant', email: 'acc@biuro.pl', name: 'Księgowa biura' }
    const { GET } = await import('@/app/api/office/aml/card/route')
    const res = await GET(req('/api/office/aml/card?company=X'))
    expect(res.status).toBe(200)
    expect((await res.json()).card.notes).toContain('PODEJRZENIE')
  })
})

describe('drugie biuro i drugie konto właściciela nie widzą dokumentacji AML biura (audyt P3-01)', () => {
  const PRIVATE = ['PODEJRZENIE', 'GIIF', '200k', 'report_created', 'Beneficjent']
  const asOther = () => {
    // rola Księgowa u tego samego klienta: inne biuro albo drugie konto właściciela
    store.users.push({ id: 'acc2', role: 'accountant', email: 'acc2@inne.pl', name: 'Inne biuro' })
    store.company_users.push({ id: 'cu3', company_id: 'X', user_id: 'acc2', role: 'accountant', permissions: null })
    store.aml_persons = [{ id: 'p1', company_id: 'X', office_key: 'user:acc', full_name: 'Beneficjent' }]
    me = { id: 'acc2', role: 'accountant', email: 'acc2@inne.pl', name: 'Inne biuro' }
  }
  it('odczyt karty, listy klientów i transakcji', async () => {
    asOther()
    const { GET } = await import('@/app/api/office/aml/card/route')
    const res = await GET(req('/api/office/aml/card?company=X'))
    expect(res.status).toBe(200)
    const card = await res.json()
    expect([card.card, card.persons, card.events]).toEqual([null, [], []])
    const list = await (await import('@/app/api/office/aml/route')).GET(req('/api/office/aml'))
    const tx = await (await import('@/app/api/office/aml/transactions/route')).GET(req('/api/office/aml/transactions'))
    const text = JSON.stringify([card, await list.json(), await tx.json()])
    for (const s of PRIVATE) expect(text).not.toContain(s)
    expect(text).not.toContain('"risk":"high"')
  })
  it('zapis karty i cofnięcie decyzji nie ruszają dokumentacji pierwszego biura', async () => {
    asOther()
    const { PUT } = await import('@/app/api/office/aml/card/route')
    const body = { company_id: 'X', persons: [{ full_name: 'Nowa Osoba' }], notes: 'moja karta' }
    expect((await PUT(req('/api/office/aml/card', 'PUT', body))).status).toBe(200)
    const { POST } = await import('@/app/api/office/aml/route')
    await POST(req('/api/office/aml', 'POST', { action: 'undo_review', company_id: 'X', item_key: 'tx1' }))
    expect(store.aml_client_cards.map(c => [c.office_key, c.notes])).toEqual([
      ['user:acc', 'PODEJRZENIE: obrót gotówką'],
      ['user:acc2', 'moja karta'],
    ])
    expect(store.aml_persons.map(p => p.full_name)).toEqual(['Beneficjent', 'Nowa Osoba'])
    expect(store.aml_tx_reviews).toHaveLength(1)
  })
})
