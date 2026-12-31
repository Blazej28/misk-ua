import { describe, it, expect, vi, beforeEach } from 'vitest'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

// osoba jest Właścicielem firmy A i „Pracownikiem” (widzi tylko to, co sama dodała) w firmie C.
// MiSKa w czacie firmy A (szukaj_dokumentow, sprawdz_kontrahenta) nie może pokazać dokumentów ani kontrahentów
// firmy C dodanych przez innych.
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }))

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [
    { id: 'A', name: 'Moja Firma A', deleted_at: null },
    { id: 'C', name: 'Pracodawca C', deleted_at: null },
  ]
  store.company_users = [
    { company_id: 'A', user_id: 'u1', role: 'company_owner', permissions: null },
    { company_id: 'C', user_id: 'u1', role: 'employee', permissions: null },
    { company_id: 'C', user_id: 'boss', role: 'company_owner', permissions: null },
  ]
  store.documents = [
    {
      id: 'dC',
      company_id: 'C',
      counterparty: 'TAJNY DOSTAWCA C',
      added_by: 'boss',
      uploaded_by: 'boss',
      created_at: '2026-12-10T10:00:00Z',
      doc_date: '2026-12-10',
      amount: 9999,
    },
    {
      id: 'dA',
      company_id: 'A',
      counterparty: 'Sklep A',
      added_by: 'u1',
      uploaded_by: 'u1',
      created_at: '2026-12-10T10:00:00Z',
      doc_date: '2026-12-10',
      amount: 10,
    },
  ]
  store.ksef_imported_invoices = [
    {
      id: 'kC',
      company_id: 'C',
      subject_type: 'Subject2',
      seller_name: 'TAJNY DOSTAWCA C',
      seller_nip: '5260000009',
      issue_date: '2026-12-09',
      created_at: '2026-12-09T10:00:00Z',
      gross_amount: 123456,
    },
  ]
  store.invoice_categories = []
  store.sales_invoices = [
    {
      company_id: 'C',
      buyer_name: 'TAJNY KLIENT C',
      buyer_nip: '5260000010',
      gross_total: 50000,
      issue_date: '2026-12-01',
      status: 'issued',
    },
  ]
  store.invoice_contractors = []
})

describe('MiSKa – firma, w której osoba jest tylko Pracownikiem', () => {
  it('szukaj_dokumentow w czacie firmy A nie pokazuje cudzych dokumentów firmy C', async () => {
    const { searchDocuments } = await import('@/lib/si-msk/doc-search')
    const out = await searchDocuments(
      fakeClient() as never,
      { userId: 'u1', companyId: 'A', isSuperAdmin: false },
      { fraza: null },
      new Date('2026-12-16T10:00:00Z'),
    )
    expect(out).not.toMatch(/TAJNY DOSTAWCA C/)
  })
  it('sprawdz_kontrahenta nie przeszukuje kontrahentów firmy C', async () => {
    const { contractorReport } = await import('@/lib/si-msk/contractor-check')
    const out = await contractorReport(
      fakeClient() as never,
      { companyId: 'A', userId: 'u1', isSuperAdmin: false },
      'TAJNY KLIENT',
    )
    expect(out).not.toMatch(/Pracodawca C|50\s?000|TAJNY KLIENT C/)
  })
  it('firmy z pełniejszą rolą nadal są przeszukiwane (A – Właściciel, C – Tylko podgląd)', async () => {
    store.company_users = store.company_users.map(r =>
      r.company_id === 'C' && r.user_id === 'u1' ? { ...r, role: 'viewer' } : r,
    )
    const { searchDocuments } = await import('@/lib/si-msk/doc-search')
    const out = await searchDocuments(
      fakeClient() as never,
      { userId: 'u1', companyId: 'A', isSuperAdmin: false },
      { fraza: null },
      new Date('2026-12-16T10:00:00Z'),
    )
    expect(out).toMatch(/Sklep A/)
    expect(out).toMatch(/TAJNY DOSTAWCA C/)
  })
})
