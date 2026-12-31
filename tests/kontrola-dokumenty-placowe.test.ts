/**
 * „Kontrola z urzędu” i wyciąg bankowy a dokumenty płacowe: osoba bez Kadr nie dostaje listy płac ani akt
 * przez pozycję kontroli, paczkę ZIP, odczyt pisma ani podpinanie dokumentu do operacji bankowej.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { strFromU8, unzipSync } from 'fflate'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

const C = '11111111-1111-4111-8111-111111111111'
const LISTA = '22222222-2222-4222-8222-222222222221'
const FAKTURA = '22222222-2222-4222-8222-222222222223'
const K = '33333333-3333-4333-8333-333333333333'
const TX = '44444444-4444-4444-8444-444444444444'
const me = { id: 'u1', role: 'user', email: 'u1@x.pl', name: 'Osoba' }
const h = vi.hoisted(() => ({ zip: null as Uint8Array | null, path: '', ai: 0 }))

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me, getSession: async () => ({ user: me }) }))
vi.mock('next/server', async original => ({
  ...(await original<typeof import('next/server')>()),
  after: () => {},
}))
vi.mock('@vercel/blob', () => ({
  get: async (p: string) => ({
    statusCode: 200,
    stream: new Blob([p.includes('lista-plac') ? 'ZAROBKI' : 'FAKTURA']).stream(),
    headers: new Headers(),
    blob: { contentType: 'application/pdf', size: 7 },
  }),
}))
vi.mock('@/lib/storage/private-blob', async original => ({
  ...(await original<typeof import('@/lib/storage/private-blob')>()),
  putPrivateFile: async (path: string, bytes: Uint8Array) => {
    h.zip = new Uint8Array(bytes)
    h.path = path
    return { url: `/api/files/${path}`, pathname: path }
  },
}))
vi.mock('@/lib/inspections/notice', () => ({
  NOTICE_MAX_BYTES: 1e7,
  analyzeNotice: async () => {
    h.ai++
    return { proposal: {}, ai: true }
  },
}))

const doc = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  company_id: C,
  uploaded_by: 'ksiegowa',
  file_name: name,
  original_file_name: name,
  file_path: `documents/${C}/${name}`,
  file_url: `/api/files/documents/${C}/${name}`,
  mime_type: 'application/pdf',
  document_type: 'other',
  doc_date: null,
  amount: null,
  bank_transaction_id: null,
  created_at: '2026-12-10T10:00:00Z',
  ...extra,
})
const role = (r: string, permissions: string[] | null = null) => {
  store.company_users = [{ company_id: C, user_id: 'u1', role: r, permissions }]
}
const params = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  h.zip = null
  h.ai = 0
  store.companies = [{ id: C, name: 'Firma Test', deleted_at: null }]
  store.documents = [
    doc(LISTA, 'lista-plac.pdf', { verification_note: 'Dokument płacowy od księgowej: Lista płac 11.2026' }),
    doc(FAKTURA, 'faktura-paliwo.pdf'),
  ]
  store.payroll_entries = []
  store.authority_inspections = [
    {
      id: K,
      company_id: C,
      kind: 'other',
      title: 'Kontrola',
      authority: 'US',
      status: 'open',
      period_from: '2026-01-01',
      period_to: '2026-12-31',
      deadline: null,
      notice_document_id: null,
      extra_items: [{ key: 'x_1', label: 'Dokumenty z pisma' }],
      item_state: { x_1: { docs: [LISTA, FAKTURA] } },
      updated_at: '2026-12-10T10:00:00Z',
    },
  ]
  store.bank_transactions = [
    { id: TX, company_id: C, bank_account_id: null, booking_date: '2026-12-10', amount: -100, counterparty_name: 'X' },
  ]
})

const view = async () => {
  const { GET } = await import('@/app/api/kontrole/[id]/route')
  const res = await GET(new NextRequest(`https://x.pl/api/kontrole/${K}`), params(K))
  expect(res.status).toBe(200)
  return (await res.json()) as { inspection: { items: { key: string; status: string; manual: { id: string }[] }[] } }
}
const zipText = async () => {
  const { POST } = await import('@/app/api/kontrole/[id]/paczka/route')
  const res = await POST(new NextRequest(`https://x.pl/api/kontrole/${K}/paczka`, { method: 'POST' }), params(K))
  expect(res.status).toBe(200)
  return Object.entries(unzipSync(h.zip!))
    .map(([n, b]) => `${n}\n${/\.pdf$/.test(n) && b.length > 50 ? '' : strFromU8(b)}`)
    .join('\n')
}

describe('Fakturzysta bez Kadr', () => {
  beforeEach(() => role('invoicer', ['invoices', 'documents', 'bank']))

  it('w pozycji kontroli widzi fakturę, a nie listę płac', async () => {
    const item = (await view()).inspection.items.find(i => i.key === 'x_1')!
    expect(item.manual.map(m => m.id)).toEqual([FAKTURA])
  })

  it('paczka ZIP nie zawiera listy płac', async () => {
    const out = await zipText()
    expect(out).toContain('FAKTURA')
    expect(out).not.toMatch(/ZAROBKI|lista-plac/)
  })

  it('nie dołączy listy płac do kontroli po samym numerze', async () => {
    store.authority_inspections[0].item_state = {}
    const { PATCH } = await import('@/app/api/kontrole/[id]/route')
    const res = await PATCH(
      new NextRequest(`https://x.pl/api/kontrole/${K}`, {
        method: 'PATCH',
        body: JSON.stringify({ add_docs: { key: 'x_1', ids: [LISTA, FAKTURA] } }),
      }),
      params(K),
    )
    expect(res.status).toBe(200)
    expect((store.authority_inspections[0].item_state as { x_1: { docs: string[] } }).x_1.docs).toEqual([FAKTURA])
  })

  it('MiSKa nie czyta listy płac jako pisma z urzędu', async () => {
    const { POST } = await import('@/app/api/kontrole/analiza/route')
    const call = (id: string) =>
      POST(
        new NextRequest('https://x.pl/api/kontrole/analiza', {
          method: 'POST',
          body: JSON.stringify({ company_id: C, document_id: id }),
        }),
      )
    expect((await call(LISTA)).status).toBe(404)
    expect(h.ai).toBe(0)
    expect((await call(FAKTURA)).status).toBe(200)
  })

  it.each(['scope=mine', `companyId=${C}`])('„Wszystkie dokumenty” (%s) bez listy płac', async q => {
    const { GET } = await import('@/app/api/documents/inbox/route')
    const res = await GET(new NextRequest(`https://x.pl/api/documents/inbox?status=all&${q}`))
    const out = JSON.stringify(await res.json())
    expect(out).toContain('faktura-paliwo')
    expect(out).not.toContain('lista-plac')
  })

  it('„Projekt z plików” nie czyta listy płac', async () => {
    const { POST } = await import('@/app/api/projects/from-files/route')
    const res = await POST(
      new NextRequest('https://x.pl/api/projects/from-files', {
        method: 'POST',
        body: JSON.stringify({ action: 'analyze', company_id: C, sources: [{ documentId: LISTA }] }),
      }),
    )
    expect(res.status).toBe(404)
  })

  it('podpinanie dokumentu do operacji bankowej nie pokazuje listy płac', async () => {
    const { GET } = await import('@/app/api/invoicing/bank/transactions/[id]/documents/route')
    const res = await GET(new NextRequest(`https://x.pl/api/x?q=`), params(TX))
    const out = JSON.stringify(await res.json())
    expect(out).toContain('faktura-paliwo')
    expect(out).not.toContain('lista-plac')
  })
})

describe('Właściciel', () => {
  beforeEach(() => role('company_owner'))

  it('widzi obie pozycje i dostaje oba pliki w paczce', async () => {
    const item = (await view()).inspection.items.find(i => i.key === 'x_1')!
    expect(item.manual.map(m => m.id).sort()).toEqual([LISTA, FAKTURA].sort())
    const { GET } = await import('@/app/api/documents/inbox/route')
    const inbox = await GET(new NextRequest('https://x.pl/api/documents/inbox?status=all&scope=mine'))
    expect(JSON.stringify(await inbox.json())).toContain('lista-plac')
    const out = await zipText()
    expect(out).toMatch(/ZAROBKI/)
    expect(out).toContain('lista-plac.pdf\n')
    expect(out).not.toContain('.pdf.pdf')
    // adresu paczki nie da się zgadnąć z numeru kontroli i godziny
    expect(h.path).toMatch(/-[0-9a-f]{8}-[0-9a-f-]{27}\.zip$/)
  })
})
