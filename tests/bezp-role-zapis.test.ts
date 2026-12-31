import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

// role bez prawa do danych albo do zapisu dostają 403, a obce osoby i wzorce
// innych firm nie są używane.
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method, body: body ? JSON.stringify(body) : undefined })

const as = (id: string, role = 'client') => {
  me = { id, role, email: `${id}@x.pl`, name: id }
}
const member = (company: string, user: string, role: string) =>
  store.company_users.push({ id: `${company}-${user}`, company_id: company, user_id: user, role, permissions: null })

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [
    { id: 'A', name: 'Firma A', nip: '1111111111', deleted_at: null },
    { id: 'B', name: 'Firma B', nip: '2222222222', deleted_at: null },
  ]
  store.users = [
    { id: 'own', role: 'client', email: 'own@x.pl', name: 'Właściciel A' },
    { id: 'u', role: 'accountant', email: 'u@x.pl', name: 'Osoba' },
    { id: 'bob', role: 'client', email: 'bob@b.pl', name: 'Bob z B' },
  ]
  store.company_users = []
  member('A', 'own', 'company_owner')
  member('B', 'bob', 'company_owner')
})

describe('kolejka akceptacji AI', () => {
  beforeEach(() => {
    store.ai_interactions = [
      {
        id: 'ai1',
        company_id: 'B',
        customer_message: 'TAJNE pytanie klienta B',
        status: 'pending_accountant_approval',
        created_at: '2026-12-10',
      },
    ]
  })
  it('konto biura z rolą „Tylko podgląd” w firmie B nie widzi jej interakcji; z company_id=B → 403', async () => {
    member('B', 'u', 'viewer')
    as('u', 'accountant')
    const { GET } = await import('@/app/api/ai-approval-queue/route')
    const r1 = await GET(req('/api/ai-approval-queue'))
    expect(JSON.stringify(await r1.json())).not.toContain('TAJNE')
    const r2 = await GET(req('/api/ai-approval-queue?company_id=B'))
    expect(r2.status).toBe(403)
  })
  it('księgowa firmy B widzi interakcje', async () => {
    member('B', 'u', 'accountant')
    as('u', 'accountant')
    const { GET } = await import('@/app/api/ai-approval-queue/route')
    const r = await GET(req('/api/ai-approval-queue?company_id=B'))
    expect(JSON.stringify(await r.json())).toContain('TAJNE')
  })
})

describe('Centrum AI – nowa rozmowa', () => {
  for (const role of ['viewer', 'hr']) {
    it(`${role} → 403, bez nowej rozmowy`, async () => {
      member('A', 'u', role)
      as('u')
      const { POST } = await import('@/app/api/ai-center/conversations/route')
      const r = await POST(req('/api/ai-center/conversations', 'POST', { company_id: 'A', contact_phone: '+48500' }))
      expect(r.status).toBe(403)
      expect(store.conversations ?? []).toHaveLength(0)
    })
  }
  it('księgowa firmy → rozmowa z numerem osoby z firmy zapisana', async () => {
    member('A', 'u', 'accountant')
    as('u', 'accountant')
    store.users.find(x => x.id === 'own')!.phone = '+48 500 100 200'
    const { POST } = await import('@/app/api/ai-center/conversations/route')
    const r = await POST(
      req('/api/ai-center/conversations', 'POST', { company_id: 'A', contact_phone: '+48500100200' }),
    )
    expect(r.status).toBeLessThan(300)
    expect(store.conversations).toHaveLength(1)
  })
  it('H-05: numer spoza firmy → 403, bez rozmowy (WhatsApp na dowolny numer)', async () => {
    member('A', 'u', 'accountant')
    as('u', 'accountant')
    const { POST } = await import('@/app/api/ai-center/conversations/route')
    const r = await POST(
      req('/api/ai-center/conversations', 'POST', { company_id: 'A', contact_phone: '+48600700800' }),
    )
    expect(r.status).toBe(403)
    expect(store.conversations ?? []).toHaveLength(0)
  })
})

describe('ocena odpowiedzi AI nie zmienia wzorców innej firmy', () => {
  beforeEach(() => {
    store.ai_response_templates = [
      { id: 't1', company_id: 'B', intent_key: 'vat', template_text: 'Wzorzec B', usage_count: 5, wrong_count: 0 },
    ]
  })
  it('konto biura bez companyId → 400, wzorzec B bez zmian', async () => {
    as('u', 'accountant')
    const { POST } = await import('@/app/api/ai/answer-feedback/route')
    const r = await POST(
      req('/api/ai/answer-feedback', 'POST', { aiAnswer: 'Wzorzec B', intentKey: 'vat', feedbackType: 'wrong' }),
    )
    expect(r.status).toBe(400)
    expect(store.ai_response_templates[0].usage_count).toBe(5)
  })
  it('księgowa firmy A oceniająca tekst wzorca B nie zmienia wzorca B', async () => {
    member('A', 'u', 'accountant')
    as('u', 'accountant')
    const { POST } = await import('@/app/api/ai/answer-feedback/route')
    await POST(
      req('/api/ai/answer-feedback', 'POST', {
        companyId: 'A',
        aiAnswer: 'Wzorzec B',
        intentKey: 'vat',
        feedbackType: 'wrong',
      }),
    )
    expect(store.ai_response_templates[0].usage_count).toBe(5)
    expect(store.ai_response_templates[0].wrong_count).toBe(0)
  })
})

describe('ścieżki akceptacji tylko z osobami firmy', () => {
  const body = (ids: string[]) => ({
    company_id: 'A',
    kind: 'purchase',
    name: 'Koszty',
    steps: [{ name: 'Etap 1', approver_ids: ids }],
  })
  it('osoba z innej firmy → 400, bez ścieżki', async () => {
    as('own')
    const { POST } = await import('@/app/api/approvals/paths/route')
    const r = await POST(req('/api/approvals/paths', 'POST', body(['bob'])))
    expect(r.status).toBe(400)
    expect(store.approval_paths ?? []).toHaveLength(0)
  })
  it('kategoria kosztów innej firmy → 400', async () => {
    store.invoice_categories = [{ id: 'catB', company_id: 'B', name: 'Obca' }]
    as('own')
    const { POST } = await import('@/app/api/approvals/paths/route')
    const r = await POST(req('/api/approvals/paths', 'POST', { ...body(['own']), category_id: 'catB' }))
    expect(r.status).toBe(400)
  })
  it('osoba z firmy → zapis', async () => {
    as('own')
    const { POST } = await import('@/app/api/approvals/paths/route')
    const r = await POST(req('/api/approvals/paths', 'POST', body(['own'])))
    expect(r.status).toBe(200)
    expect(store.approval_paths).toHaveLength(1)
  })
  it('imiona akceptujących tylko osób z firmy', async () => {
    const { userNames } = await import('@/lib/approvals/server')
    expect(await userNames(['own', 'bob'], 'A')).toEqual({ own: 'Właściciel A' })
  })
})

describe('Cofnij wymaga prawa zapisu', () => {
  it('„Tylko podgląd” → 403', async () => {
    member('A', 'u', 'viewer')
    as('u')
    const { POST } = await import('@/app/api/cofnij/route')
    const r = await POST(req('/api/cofnij', 'POST', { company_id: 'A', ops: ['op1'] }))
    expect(r.status).toBe(403)
  })
})

describe('stan integracji KSeF', () => {
  it('bez company_id → 400 (bez „pierwszej firmy”)', async () => {
    member('A', 'u', 'employee')
    as('u')
    store.ksef_integrations = [{ id: 'k1', company_id: 'A', nip: '1111111111', last_error: 'x' }]
    const { GET } = await import('@/app/api/integrations/ksef/route')
    const r = await GET(req('/api/integrations/ksef'))
    expect(r.status).toBe(400)
  })
  it('Kadry z company_id → 403; Fakturzysta → 200', async () => {
    store.ksef_integrations = [{ id: 'k1', company_id: 'A', nip: '1111111111', last_error: 'x' }]
    member('A', 'u', 'hr')
    as('u')
    const { GET } = await import('@/app/api/integrations/ksef/route')
    expect((await GET(req('/api/integrations/ksef?company_id=A'))).status).toBe(403)
    store.company_users.at(-1)!.role = 'invoicer'
    expect((await GET(req('/api/integrations/ksef?company_id=A'))).status).toBe(200)
  })
})

describe('JDG – profil księgowy', () => {
  const profile = { taxation_form: 'liniowy', vat_status: 'vat' }
  it('Fakturzysta → 403 (profil i komplet dokumentów)', async () => {
    member('A', 'u', 'invoicer')
    as('u')
    const { POST } = await import('@/app/api/jdg/route')
    const r1 = await POST(req('/api/jdg', 'POST', { action: 'save-accounting-profile', companyId: 'A', profile }))
    expect(r1.status).toBe(403)
    const r2 = await POST(
      req('/api/jdg', 'POST', { action: 'confirm-documents-complete', companyId: 'A', month: '2026-11' }),
    )
    expect(r2.status).toBe(403)
    expect(store.accounting_profiles ?? []).toHaveLength(0)
  })
  it('Właściciel → zapis profilu', async () => {
    as('own')
    const { POST } = await import('@/app/api/jdg/route')
    const r = await POST(req('/api/jdg', 'POST', { action: 'save-accounting-profile', companyId: 'A', profile }))
    expect(r.status).toBe(200)
  })
})
