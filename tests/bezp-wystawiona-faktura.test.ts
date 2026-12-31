import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// wystawiona faktura (także poza KSeF) – zmiana i usunięcie tylko korektą
// albo anulowaniem. Atrapa bazy, dane syntetyczne.

type Row = Record<string, unknown>
let invoice: Row = {}
let payments = 0
const writes: string[] = []

function query(table: string) {
  let op = 'select'
  let head = false
  const q: Record<string, unknown> = {
    select: (_c?: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
    update: () => ((op = 'update'), writes.push(`update ${table}`), q),
    delete: () => ((op = 'delete'), writes.push(`delete ${table}`), q),
    insert: () => ((op = 'insert'), writes.push(`insert ${table}`), q),
    eq: () => q,
    neq: () => q,
    in: () => q,
    order: () => q,
    maybeSingle: () => q,
    single: () => q,
    then: (res: (v: unknown) => unknown) => {
      if (op !== 'select') return Promise.resolve({ data: null, error: null }).then(res)
      if (head) return Promise.resolve({ count: table === 'sales_invoice_payments' ? payments : 0 }).then(res)
      return Promise.resolve({ data: null, error: null }).then(res)
    },
  }
  return q
}
const fake = {
  from: (t: string) => query(t),
  rpc: async (name: string) => (writes.push(`rpc ${name}`), { data: null, error: null }),
}

vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fake }))
vi.mock('@/lib/closing/check', () => ({ checkCompanyIfClosed: async () => {} }))
vi.mock('@/lib/invoicing/api-guard', () => ({
  guardCompany: async () => ({ user: { id: 'u1' } }),
  dbError: (m: string) => new Response(JSON.stringify({ error: m }), { status: 500 }),
}))
vi.mock('@/app/api/invoicing/invoices/[id]/shared', () => ({ loadInvoice: async () => invoice }))
vi.mock('@/lib/invoicing/misk-delivery', () => ({ withdrawSalesInvoiceQuietly: async () => {} }))

import { DELETE, PUT } from '@/app/api/invoicing/invoices/[id]/route'
import { invoiceEditable } from '@/lib/invoicing/invoice-lock'

const params = { params: Promise.resolve({ id: 'inv-1' }) }
const issued = (over: Row = {}) => ({
  id: 'inv-1',
  company_id: 'co-1',
  status: 'issued',
  kind: 'VAT',
  number: 'FV/1/12/2026',
  number_seq: 1,
  number_period: '2026-12',
  ksef_status: 'not_sent',
  approval_status: null,
  ...over,
})

beforeEach(() => {
  writes.length = 0
  payments = 0
})

describe('wystawiona faktura – API', () => {
  it('PUT wystawionej faktury poza KSeF → 409, bez zapisu w bazie', async () => {
    invoice = issued()
    const res = await PUT(
      new NextRequest('http://x/api/invoicing/invoices/inv-1', {
        method: 'PUT',
        body: JSON.stringify({ items: [{ name: 'Inna', quantity: 1, unit_price: 1, vat_rate: '23' }] }),
      }),
      params,
    )
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/korygując/)
    expect(writes).toEqual([])
  })

  it('DELETE wystawionej faktury poza KSeF → 409, bez usunięcia', async () => {
    invoice = issued()
    const res = await DELETE(new NextRequest('http://x', { method: 'DELETE' }), params)
    expect(res.status).toBe(409)
    expect(writes).toEqual([])
  })

  it('DELETE faktury odrzuconej w KSeF, ale z wpłatą → 409', async () => {
    invoice = issued({ ksef_status: 'rejected' })
    payments = 1
    const res = await DELETE(new NextRequest('http://x', { method: 'DELETE' }), params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/wpłaty/)
    expect(writes).toEqual([])
  })

  it('DELETE szkicu działa jak dotąd', async () => {
    invoice = issued({ status: 'draft', number: null })
    const res = await DELETE(new NextRequest('http://x', { method: 'DELETE' }), params)
    expect(res.status).toBe(200)
    expect(writes).toContain('delete sales_invoices')
  })
})

describe('invoiceEditable – kiedy wystawioną fakturę można jeszcze zmienić', () => {
  it.each([
    [{ status: 'draft' }, true],
    [{ status: 'issued', ksef_status: 'not_sent' }, false],
    [{ status: 'issued', ksef_status: 'accepted' }, false],
    [{ status: 'issued', ksef_status: 'queued', approval_status: 'pending' }, false],
    [{ status: 'issued', ksef_status: 'rejected' }, true],
    [{ status: 'issued', ksef_status: 'error' }, true],
    [{ status: 'issued', ksef_status: 'not_sent', approval_status: 'pending' }, true],
    [{ status: 'issued', ksef_status: 'not_sent', approval_status: 'rejected' }, true],
    [{ status: 'issued', ksef_status: 'not_sent', approval_status: 'approved' }, false],
    [{ status: 'issued', ksef_status: 'not_sent', photo_kind: 'photo' }, true],
    [{ status: 'issued', ksef_status: 'not_sent', source_protocol: { kind: 'photo' } }, true],
    [{ status: 'cancelled', ksef_status: 'not_sent' }, false],
  ])('%o → %s', (inv, want) => {
    expect(invoiceEditable(inv)).toBe(want)
  })
})
