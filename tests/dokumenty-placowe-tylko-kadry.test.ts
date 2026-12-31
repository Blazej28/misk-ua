/**
 * PDF z listą płac od księgowej trafia do „Moich dokumentów”. Są w nim zarobki wszystkich osób, więc bez Kadr
 * (Fakturzysta, „Tylko podgląd”) nie widać go na liście, nie otwiera się i nie znajduje go MiSKa.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

const C = '11111111-1111-4111-8111-111111111111'
const LISTA = '22222222-2222-4222-8222-222222222221'
const RACHUNEK = '22222222-2222-4222-8222-222222222222'
const FAKTURA = '22222222-2222-4222-8222-222222222223'
let me = { id: 'u1', role: 'user', email: 'u1@x.pl', name: 'Osoba' }

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me, getSession: async () => ({ user: me }) }))
vi.mock('next/server', async original => ({
  ...(await original<typeof import('next/server')>()),
  after: () => {},
}))
vi.mock('@vercel/blob', () => ({
  get: async () => ({
    statusCode: 200,
    stream: new Blob(['x']).stream(),
    headers: new Headers(),
    blob: { contentType: 'application/pdf', size: 1 },
  }),
  head: async () => ({ contentType: 'application/pdf', size: 1 }),
}))

const doc = (id: string, name: string, extra: Record<string, unknown>) => ({
  id,
  company_id: C,
  uploaded_by: 'ksiegowa',
  file_name: name,
  original_file_name: name,
  file_path: `documents/${C}/${name}`,
  file_url: `/api/files/documents/${C}/${name}`,
  document_type: 'other',
  created_at: '2026-12-10T10:00:00Z',
  ...extra,
})
const role = (r: string, permissions: string[] | null = null) => {
  store.company_users = [{ company_id: C, user_id: 'u1', role: r, permissions }]
}

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  me = { id: 'u1', role: 'user', email: 'u1@x.pl', name: 'Osoba' }
  store.companies = [{ id: C, name: 'Firma Test', deleted_at: null }]
  store.documents = [
    doc(LISTA, 'lista-plac.pdf', { verification_note: 'Dokument płacowy od księgowej: Lista płac 11.2026' }),
    // Notatkę zmienia przycisk „Potwierdź”; zostaje powiązanie z listą płac
    doc(RACHUNEK, 'rachunek-zlecenie.pdf', { verification_note: 'Potwierdzone ręcznie (2026-12-11)' }),
    doc(FAKTURA, 'faktura-paliwo.pdf', { counterparty: 'Stacja' }),
  ]
  store.payroll_entries = [{ id: 'p1', company_id: C, details: { document_id: RACHUNEK }, document_id: RACHUNEK }]
})

const list = async () => {
  const { GET } = await import('@/app/api/documents/list/route')
  const res = await GET(new NextRequest(`https://x.pl/api/documents/list?companyId=${C}`))
  expect(res.status).toBe(200)
  return JSON.stringify(await res.json())
}
const file = async (name: string) => {
  const { GET } = await import('@/app/api/files/[...path]/route')
  const path = ['documents', C, name]
  store.documents = store.documents.filter(d => d.file_name === name)
  return (await GET(new NextRequest(`https://x.pl/api/files/${path.join('/')}`), { params: Promise.resolve({ path }) }))
    .status
}
const search = async () => {
  const { searchDocuments } = await import('@/lib/si-msk/doc-search')
  return searchDocuments(
    fakeClient() as never,
    { userId: 'u1', companyId: C, isSuperAdmin: false },
    { fraza: null },
    new Date('2026-12-16T10:00:00Z'),
  )
}

describe.each(['viewer', 'invoicer'])('bez Kadr: %s', r => {
  beforeEach(() => role(r))
  it('lista dokumentów bez płac, faktura zostaje', async () => {
    const out = await list()
    expect(out).not.toMatch(/lista-plac|rachunek-zlecenie/)
    expect(out).toMatch(/faktura-paliwo/)
  })
  it('plik z listą płac się nie otwiera', async () => {
    expect(await file('lista-plac.pdf')).toBe(404)
  })
  it('rachunek powiązany z listą płac się nie otwiera', async () => {
    expect(await file('rachunek-zlecenie.pdf')).toBe(404)
  })
  it('zwykła faktura się otwiera', async () => {
    expect(await file('faktura-paliwo.pdf')).toBe(200)
  })
  it('MiSKa nie znajduje dokumentu płacowego', async () => {
    const out = await search()
    expect(out).not.toMatch(new RegExp(`${LISTA}|${RACHUNEK}`))
    expect(out).toMatch(/Stacja/)
  })
})

it('Fakturzysta nie zmieni ani nie prześle dalej dokumentu płacowego', async () => {
  role('invoicer', ['invoices', 'documents'])
  const { requireRowCompanyAccess } = await import('@/lib/auth/company-access')
  const status = async (id: string) =>
    (await requireRowCompanyAccess('documents', id, { permission: 'documents', write: true })).error?.status ?? 200
  expect(await status(LISTA)).toBe(404)
  expect(await status(RACHUNEK)).toBe(404)
  expect(await status(FAKTURA)).toBe(200)
})

it('własny plik widać dalej, np. pracownik swój rachunek', async () => {
  role('employee')
  store.documents.find(d => d.id === RACHUNEK)!.uploaded_by = 'u1'
  const out = await list()
  expect(out).toMatch(/rachunek-zlecenie/)
  expect(out).not.toMatch(/lista-plac/)
  expect(await file('rachunek-zlecenie.pdf')).toBe(200)
})

it('właściciel (z Kadrami) nadal widzi i otwiera dokumenty płacowe', async () => {
  role('company_owner')
  expect(await list()).toMatch(/lista-plac/)
  expect(await search()).toContain(LISTA)
  expect(await file('lista-plac.pdf')).toBe(200)
})
