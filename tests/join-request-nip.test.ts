import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Atrapa bazy: firma o NIP 1234567890 należy do „own”; zapisujemy wszystkie inserty
const inserts: { table: string; row: Record<string, unknown> }[] = []
let me: { id: string; role: string; email: string; name: string } | null = null
const companies = [{ id: 'B', name: 'TASK sp. z o.o.', nip: '1234567890', created_at: '2026-01-01', deleted_at: null }]
const memberships = [{ id: 'cu-1', user_id: 'own', company_id: 'B', role: 'company_owner', users: { id: 'own', email: 'own@x.pl', phone: null } }]

vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false, sendEmail: async () => ({}), textToHtml: () => '' }))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 0 }))
vi.mock('@/lib/whatsapp/send', () => ({ twilioConfigured: () => false, sessionOpen: async () => false, sendWhatsAppText: async () => ({ ok: false }) }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      let inserted: Record<string, unknown> | null = null
      const chain = (op: string) => (...args: unknown[]) => {
        if (op === 'eq') f[args[0] as string] = args[1]
        if (op === 'insert') {
          inserted = args[0] as Record<string, unknown>
          inserts.push({ table, row: inserted })
        }
        return q
      }
      for (const op of ['select', 'eq', 'in', 'is', 'order', 'limit', 'update', 'insert', 'ilike', 'maybeSingle', 'single'])
        q[op] = chain(op)
      q.then = (res: (v: unknown) => void) => {
        if (inserted) return res({ data: { id: 'new', ...inserted }, error: null })
        if (table === 'companies') return res({ data: companies.filter(c => !f.nip || c.nip === f.nip), error: null })
        if (table === 'company_users')
          return res({
            data: memberships.filter(m => (!f.user_id || m.user_id === f.user_id) && (!f.company_id || m.company_id === f.company_id)),
            error: null,
          })
        res({ data: [], error: null })
      }
      return q
    },
  }),
}))

beforeEach(() => {
  inserts.length = 0
})

const post = (url: string, body: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('NIP firmy, która już jest w systemie', () => {
  it('dodanie firmy z cudzym NIP: tylko prośba do właściciela, bez dostępu do danych', async () => {
    me = { id: 'emp', role: 'client', email: 'emp@x.pl', name: 'Pracownik' }
    const { POST } = await import('@/app/api/company/route')
    const res = await POST(post('/api/company', { name: 'TASK', nip: '123-456-78-90', userId: 'emp' }))
    const json = await res.json()
    expect(res.status).toBe(202)
    expect(json.joinRequestSent).toBe(true)
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
    expect(inserts.some(i => i.table === 'companies')).toBe(false)
    const req = inserts.find(i => i.table === 'company_invitations')
    expect(req?.row).toMatchObject({ company_id: 'B', kind: 'request', user_id: 'emp' })
    expect(inserts.some(i => i.table === 'client_notifications' && i.row.company_id === 'B')).toBe(true)
  })

  it('rejestracja z cudzym NIP: konto bez firmy + prośba, bez company_users', async () => {
    me = null
    const { POST } = await import('@/app/api/auth/register/route')
    const res = await POST(
      post('/api/auth/register', { name: 'Wspólnik', email: 'w@x.pl', password: 'haslo12345', companyName: 'TASK', nip: '1234567890', role: 'owner' }),
    )
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.joinRequestSent).toBe(true)
    expect(json.companyId).toBeNull()
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
    expect(inserts.some(i => i.table === 'companies')).toBe(false)
    const user = inserts.find(i => i.table === 'users')
    expect(user?.row.role).toBe('client')
    expect(inserts.some(i => i.table === 'company_invitations' && i.row.company_id === 'B')).toBe(true)
  })
})
