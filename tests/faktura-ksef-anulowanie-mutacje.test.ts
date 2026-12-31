import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Anulowanie faktury przyjętej przez KSeF – test zachowania dopisany po teście mutacyjnym
 *: usunięcie „accepted” z LOCKED_KSEF_STATUSES nie psuło żadnego testu, a trasa anulowania
 * przepuściłaby wtedy fakturę z numerem KSeF (taką fakturę zmienia się tylko korektą).
 */

type Row = Record<string, unknown>
const invoices: Row[] = []
const member = { user_id: 'owner', company_id: 'A', role: 'company_owner', permissions: null }

vi.mock('@/lib/session', () => ({
  getSession: async () => null,
  getSessionUser: async () => ({ id: 'owner', role: 'client', email: 'o@t', name: 'o' }),
}))
vi.mock('@/lib/auth/superadmin-audit', () => ({ noteSuperAdminCompanyAccess: async () => undefined }))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))
vi.mock('@/lib/closing/check', () => ({ checkCompanyIfClosed: async () => undefined }))
vi.mock('@/lib/invoicing/misk-delivery', () => ({ withdrawSalesInvoiceQuietly: async () => undefined }))
vi.mock('@/lib/office-commission/server', () => ({ processOfficeCancellation: async () => undefined }))
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => {
      const rows = () => (t === 'sales_invoices' ? invoices : t === 'company_users' ? [member] : [])
      const f: ((r: Row) => boolean)[] = []
      let patch: Row | null = null
      const run = () => {
        const hit = rows().filter(r => f.every(x => x(r)))
        if (patch) hit.forEach(r => Object.assign(r, patch))
        return { data: hit, error: null }
      }
      const q: Record<string, unknown> = {
        select: () => q,
        update: (p: Row) => ((patch = p), q),
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        is: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
      }
      return q
    },
  }),
}))

import { POST } from '@/app/api/invoicing/invoices/[id]/cancel/route'

const cancel = (id: string) =>
  POST(new NextRequest(`https://app.test/api/invoicing/invoices/${id}/cancel`, { method: 'POST' }), {
    params: Promise.resolve({ id }),
  })

beforeEach(() => {
  invoices.length = 0
  invoices.push(
    { id: 'ksef', company_id: 'A', status: 'issued', ksef_status: 'accepted', number: 'FV 1/12/2026' },
    { id: 'poza', company_id: 'A', status: 'issued', ksef_status: null, number: 'FV 2/12/2026' },
  )
})

describe('anulowanie faktury a KSeF', () => {
  it('faktura przyjęta przez KSeF → 409, status bez zmian', async () => {
    const res = await cancel('ksef')
    expect(res.status).toBe(409)
    expect(invoices.find(r => r.id === 'ksef')?.status).toBe('issued')
  })
  it('faktura poza KSeF → anulowana', async () => {
    const res = await cancel('poza')
    expect(res.status).toBe(200)
    expect(invoices.find(r => r.id === 'poza')?.status).toBe('cancelled')
  })
})
