import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * „Czego od Ciebie potrzebujemy” → „Wgraj plik”: klient może oznaczyć brak jako dostarczony tylko z plikiem
 * dodanym w tej samej firmie; bez pliku albo z plikiem innej firmy – odmowa. Księgowa jak dotąd.
 */
type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
const updates: { table: string; row: Row }[] = []
let accountant = false

vi.mock('@/lib/auth/company-access', () => ({
  requireUser: async () => ({ user: { id: 'u1' } }),
  canAccessCompany: async () => true,
}))
vi.mock('@/lib/braki/server', () => ({ isCompanyAccountant: async () => accountant }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const f: ((r: Row) => boolean)[] = []
      let upd: Row | null = null
      const q: Record<string, unknown> = {}
      const rows = () => (tables[table] ?? []).filter(r => f.every(x => x(r)))
      Object.assign(q, {
        select: () => q,
        update: (row: Row) => ((upd = row), updates.push({ table, row }), q),
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => res({ data: upd ? rows() : rows(), error: null }),
      })
      return q
    },
  }),
}))

const ID = '11111111-1111-1111-1111-111111111111'
const DOC = '22222222-2222-2222-2222-222222222222'
const patch = async (body: Row) => {
  const { PATCH } = await import('@/app/api/braki/route')
  return PATCH(new NextRequest('https://x/api/braki', { method: 'PATCH', body: JSON.stringify(body) }))
}

beforeEach(() => {
  updates.length = 0
  accountant = false
  tables = {
    missing_requests: [{ id: ID, company_id: 'C' }],
    documents: [{ id: DOC, company_id: 'C', file_name: 'x.pdf', original_file_name: 'faktura-orlen.pdf' }],
  }
})

describe('Lista braków – klient wgrywa plik', () => {
  it('z plikiem tej firmy: dostarczone z notką o pliku', async () => {
    const res = await patch({ company_id: 'C', id: ID, status: 'delivered', document_id: DOC })
    expect(res.status).toBe(200)
    expect(updates[0].row).toMatchObject({ status: 'delivered', client_note: 'Dodano plik: faktura-orlen.pdf' })
  })
  it('bez pliku: 400, bez zmian', async () => {
    const res = await patch({ company_id: 'C', id: ID, status: 'delivered' })
    expect(res.status).toBe(400)
    expect(updates).toHaveLength(0)
  })
  it('plik innej firmy: 404, bez zmian', async () => {
    tables.documents[0].company_id = 'INNA'
    const res = await patch({ company_id: 'C', id: ID, status: 'delivered', document_id: DOC })
    expect(res.status).toBe(404)
    expect(updates).toHaveLength(0)
  })
  it('klient nie usuwa pozycji (cancelled) – jak dotąd', async () => {
    const res = await patch({ company_id: 'C', id: ID, status: 'cancelled' })
    expect(res.status).toBe(403)
  })
})
