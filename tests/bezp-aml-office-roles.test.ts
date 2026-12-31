import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

// rejestr zgłoszeń AML/GIIF, ustawienia i szkolenia biura tylko dla Właściciela,
// Administratora i Księgowej w firmie biura – nie dla Pracownika, Kadr, Fakturzysty czy „Tylko podgląd”.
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

const SECRET = 'PODEJRZENIE: wpłaty gotówkowe klienta'

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [{ id: 'X', name: 'Biuro X', nip: '1111111111', legal_form: 'spzoo', deleted_at: null }]
  store.users = [
    { id: 'boss', role: 'accountant', email: 'boss@x.pl', name: 'Szefowa biura' },
    { id: 'emp', role: 'accountant', email: 'emp@x.pl', name: 'Pracownik' },
  ]
  store.company_users = [
    { id: 'cu1', company_id: 'X', user_id: 'boss', role: 'company_owner', permissions: null },
    { id: 'cu2', company_id: 'X', user_id: 'emp', role: 'viewer', permissions: null },
  ]
  store.aml_reports = [
    { id: 'r1', office_key: 'X', company_id: null, description: SECRET, status: 'sent', created_at: '2026-12-01' },
  ]
  store.aml_office_settings = [{ office_key: 'X', responsible_name: 'Szefowa biura' }]
  store.aml_trainings = [{ id: 't1', office_key: 'X', person_name: 'Szefowa', trained_at: '2026-01-10' }]
})

describe('AML biura a rola w firmie biura', () => {
  for (const role of ['viewer', 'employee', 'hr', 'invoicer']) {
    it(`${role} w firmie biura: GET ?office=X → 403, bez rejestru zgłoszeń`, async () => {
      store.company_users[1].role = role
      me = store.users[1]
      const { GET } = await import('@/app/api/office/aml/route')
      const res = await GET(req('/api/office/aml?office=X'))
      expect(res.status).toBe(403)
      expect(JSON.stringify(await res.json())).not.toContain(SECRET)
    })
  }

  it('Pracownik: POST save_report / save_settings / delete_training → 403, dane biura bez zmian', async () => {
    store.company_users[1].role = 'employee'
    me = store.users[1]
    const { POST } = await import('@/app/api/office/aml/route')
    const r1 = await POST(
      req('/api/office/aml', 'POST', { office: 'X', action: 'save_report', id: 'r1', description: 'nadpisane' }),
    )
    expect(r1.status).toBe(403)
    const r2 = await POST(
      req('/api/office/aml', 'POST', { office: 'X', action: 'save_settings', responsible_name: 'Ja' }),
    )
    expect(r2.status).toBe(403)
    const r3 = await POST(req('/api/office/aml', 'POST', { office: 'X', action: 'delete_training', id: 't1' }))
    expect(r3.status).toBe(403)
    expect(store.aml_reports[0].description).toBe(SECRET)
    expect(store.aml_office_settings[0].responsible_name).toBe('Szefowa biura')
    expect(store.aml_trainings).toHaveLength(1)
  })

  for (const role of ['company_owner', 'accountant']) {
    it(`${role} w firmie biura widzi rejestr zgłoszeń`, async () => {
      store.company_users[1].role = role
      me = store.users[1]
      const { GET } = await import('@/app/api/office/aml/route')
      const res = await GET(req('/api/office/aml?office=X'))
      expect(res.status).toBe(200)
      expect(JSON.stringify(await res.json())).toContain(SECRET)
    })
  }
})
