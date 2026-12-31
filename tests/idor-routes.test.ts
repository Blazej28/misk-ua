import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Atrapa bazy: zapisuje filtry zapytań, company_users z tablicy
const calls: { table: string; op: string; args: unknown[] }[] = []
let memberships: { user_id: string; company_id: string; role: string }[] = []
let me: { id: string; role: string; email: string; name: string } | null = null

vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      const rec =
        (op: string) =>
        (...args: unknown[]) => {
          calls.push({ table, op, args })
          if (op === 'eq') f[args[0] as string] = args[1]
          return q
        }
      for (const op of [
        'select',
        'eq',
        'in',
        'is',
        'or',
        'ilike',
        'order',
        'limit',
        'update',
        'insert',
        'maybeSingle',
        'single',
      ])
        q[op] = rec(op)
      q.then = (res: (v: unknown) => void) => {
        if (table === 'company_users') {
          res({
            data: memberships.filter(
              m => (!f.user_id || m.user_id === f.user_id) && (!f.company_id || m.company_id === f.company_id),
            ),
            error: null,
          })
        } else res({ data: [], error: null })
      }
      return q
    },
  }),
}))

beforeEach(() => {
  calls.length = 0
  memberships = [
    { user_id: 'acc', company_id: 'A', role: 'accountant' },
    { user_id: 'own', company_id: 'B', role: 'company_owner' },
  ]
})

const get = (url: string) => new NextRequest(new URL(url, 'https://x'))

describe('GET /api/documents (dokumenty z WhatsApp)', () => {
  it('allCompanies=true u księgowej = tylko jej firmy (scenariusz 2)', async () => {
    me = { id: 'acc', role: 'accountant', email: 'a', name: 'a' }
    const { GET } = await import('@/app/api/documents/route')
    const res = await GET(get('/api/documents?allCompanies=true'))
    expect(res.status).toBe(200)
    const inCall = calls.find(c => c.table === 'whatsapp_messages' && c.op === 'in')
    expect(inCall?.args).toEqual(['company_id', ['A']])
  })
  it('companyId cudzej firmy → 403 (IDOR, scenariusz 9)', async () => {
    me = { id: 'acc', role: 'accountant', email: 'a', name: 'a' }
    const { GET } = await import('@/app/api/documents/route')
    const res = await GET(get('/api/documents?companyId=B'))
    expect(res.status).toBe(403)
  })
  it('companyIds z cudzą firmą: cudza zostaje odfiltrowana', async () => {
    me = { id: 'own', role: 'company_owner', email: 'o', name: 'o' }
    const { GET } = await import('@/app/api/documents/route')
    await GET(get('/api/documents?companyIds=A,B'))
    const inCall = calls.find(c => c.table === 'whatsapp_messages' && c.op === 'in')
    expect(inCall?.args).toEqual(['company_id', ['B']])
  })
  it('bez sesji → 401', async () => {
    me = null
    const { GET } = await import('@/app/api/documents/route')
    expect((await GET(get('/api/documents?allCompanies=true'))).status).toBe(401)
  })
})

describe('inne trasy z companyId w adresie', () => {
  it('GET /api/tax-obligations cudzej firmy → 403', async () => {
    me = { id: 'acc', role: 'accountant', email: 'a', name: 'a' }
    const { GET } = await import('@/app/api/tax-obligations/route')
    expect((await GET(get('/api/tax-obligations?company_id=B'))).status).toBe(403)
  })
  it('GET /api/tax-obligations bez company_id → 400 (wcześniej: wszystkie firmy)', async () => {
    me = { id: 'acc', role: 'accountant', email: 'a', name: 'a' }
    const { GET } = await import('@/app/api/tax-obligations/route')
    expect((await GET(get('/api/tax-obligations'))).status).toBe(400)
  })
  it('GET /api/companies?userId=cudzy → 403', async () => {
    me = { id: 'acc', role: 'accountant', email: 'a', name: 'a' }
    const { GET } = await import('@/app/api/companies/route')
    expect((await GET(get('/api/companies?userId=own'))).status).toBe(403)
  })
  it('„Administrator biura” nie widzi cudzej firmy', async () => {
    me = { id: 'acc', role: 'accountant_admin', email: 'a', name: 'a' }
    const { GET } = await import('@/app/api/documents/list/route')
    expect((await GET(get('/api/documents/list?companyId=B'))).status).toBe(403)
  })
  it('pracownik klienta nie wejdzie do panelu superadmina (scenariusz 3)', async () => {
    me = { id: 'own', role: 'company_owner', email: 'o', name: 'o' }
    const { GET } = await import('@/app/api/ai-stats/route')
    expect((await GET(get('/api/ai-stats'))).status).toBe(403)
  })
})
