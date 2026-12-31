import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * (test, obejście z #146): wystawioną fakturę wolno zmienić m.in. wtedy, gdy
 * „czeka na akceptację” (approval_status = pending). „Wyślij do akceptacji” (POST /api/approvals/sale/[id]
 * { action: 'start' }) nie sprawdzało stanu faktury, więc Fakturzysta mógł wysłać do akceptacji fakturę już
 * wysłaną nabywcy e-mailem albo już zaakceptowaną, zmienić w niej kwoty i nabywcę (PUT), a administrator
 * anulował akceptację – faktura znów „zablokowana”, z innymi kwotami, bez korekty. Atrapa bazy, dane syntetyczne.
 */

type Row = Record<string, unknown>
let invoice: Row = {}
const started: string[] = []

const fake = {
  from: (table: string) => {
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: () => q,
      then: (res: (v: unknown) => unknown) =>
        Promise.resolve({ data: table === 'sales_invoices' ? invoice : [], error: null }).then(res),
    }
    return q
  },
}

const path = {
  id: 'p1',
  company_id: 'co-1',
  kind: 'sale',
  name: 'Sprzedaż powyżej 1 000 zł',
  min_amount: 1000,
  max_amount: null,
  category_id: null,
  steps: [{ name: 'Szef', approver_ids: ['boss'] }],
  active: true,
  created_at: '2026-12-01T00:00:00Z',
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fake }))
vi.mock('@/lib/auth/company-access', () => ({
  requireRowCompanyAccess: async () => ({
    companyId: 'co-1',
    access: {
      isSuperAdmin: false,
      role: 'invoicer',
      permissions: ['invoices'],
      user: { id: 'u1', name: 'Fakturzysta' },
    },
  }),
}))
vi.mock('@/lib/approvals/server', () => ({
  APPROVAL_KIND: { ksef: 'purchase', sale: 'sale' },
  APPROVAL_TABLE: { ksef: 'ksef_imported_invoices', sale: 'sales_invoices' },
  cancelApproval: async () => {},
  decide: async () => ({ ok: true }),
  loadInvoice: async () => ({
    id: 'inv-1',
    company_id: 'co-1',
    number: 'FV/7/12/2026',
    counterparty: 'Nabywca',
    gross: 12_300,
    category_id: null,
    approval_path_id: invoice.approval_path_id ?? null,
    approval_step: invoice.approval_step ?? null,
    approval_status: invoice.approval_status ?? null,
  }),
  loadPath: async () => path,
  loadPaths: async () => [path],
  startApproval: async (_t: string, inv: { id: string }) => {
    started.push(inv.id)
  },
  userNames: async () => ({}),
}))

import { GET, POST } from '@/app/api/approvals/[type]/[id]/route'
import { invoiceEditable } from '@/lib/invoicing/invoice-lock'

const params = { params: Promise.resolve({ type: 'sale', id: 'inv-1' }) }
const start = () =>
  POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ action: 'start' }) }), params)
const issued = (over: Row = {}): Row => ({
  id: 'inv-1',
  company_id: 'co-1',
  status: 'issued',
  ksef_status: 'not_sent',
  approval_status: null,
  last_emailed_at: null,
  ...over,
})

beforeEach(() => {
  started.length = 0
})

describe('akceptacja nie otwiera faktury, która już wyszła do nabywcy', () => {
  it('faktura wysłana e-mailem: „Wyślij do akceptacji” odrzucone, faktura zostaje zablokowana', async () => {
    invoice = issued({ last_emailed_at: '2026-12-10T10:00:00Z' })
    const res = await start()
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/korygując/)
    expect(started).toEqual([])
    // stan faktury po odmowie: nadal nie do edycji
    expect(invoiceEditable(invoice as { status: string })).toBe(false)
  })

  it('faktura już zaakceptowana: ponowne wysłanie do akceptacji odrzucone', async () => {
    invoice = issued({ approval_status: 'approved', approval_step: 1, approval_path_id: 'p1' })
    const res = await start()
    expect(res.status).toBe(409)
    expect(started).toEqual([])
  })

  it('GET nie pokazuje przycisku „Wyślij do akceptacji” przy fakturze wysłanej e-mailem', async () => {
    invoice = issued({ last_emailed_at: '2026-12-10T10:00:00Z' })
    const res = await GET(new NextRequest('http://x'), params)
    expect((await res.json()).can_start).toBe(false)
  })

  it('zwykła ścieżka zostaje: wystawiona, niewysłana faktura idzie do akceptacji przed KSeF', async () => {
    invoice = issued()
    const res = await start()
    expect(res.status).toBe(200)
    expect(started).toEqual(['inv-1'])
    const g = await GET(new NextRequest('http://x'), params)
    expect((await g.json()).can_start).toBe(true)
  })

  it('szkic też można wysłać do akceptacji (bez zmian)', async () => {
    invoice = issued({ status: 'draft', last_emailed_at: null })
    const res = await start()
    expect(res.status).toBe(200)
  })
})

describe('invoiceEditable: akceptacja otwiera tylko fakturę niewysłaną e-mailem', () => {
  it.each([
    [{ status: 'issued', ksef_status: 'not_sent', approval_status: 'pending' }, true],
    [{ status: 'issued', ksef_status: 'not_sent', approval_status: 'pending', last_emailed_at: '2026-12-10' }, false],
    [{ status: 'issued', ksef_status: 'not_sent', approval_status: 'rejected', last_emailed_at: '2026-12-10' }, false],
    // odrzucona w KSeF zostaje do poprawki (KSeF jej nie przyjął)
    [{ status: 'issued', ksef_status: 'rejected', last_emailed_at: '2026-12-10' }, true],
  ])('%o → %s', (inv, want) => {
    expect(invoiceEditable(inv)).toBe(want)
  })
})
