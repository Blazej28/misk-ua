import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Atrapa bazy: oczekująca prośba osoby bez konta do firmy B (właściciel „own”)
const inserts: { table: string; row: Record<string, unknown> }[] = []
const updates: { table: string; row: Record<string, unknown> }[] = []
const whatsapp: { to: string; body: string }[] = []
const emails: { to: string[]; subject: string; text: string }[] = []
const request = {
  id: 'r1',
  company_id: 'B',
  kind: 'request',
  email: 'nowy@x.pl',
  user_id: null,
  status: 'pending',
  requester_name: 'Marian Nowy',
  requester_phone: '+48500100200',
  created_at: '2026-11-26',
  users: null,
}

vi.mock('@/lib/team-server', async orig => {
  const real = (await orig()) as Record<string, unknown>
  return {
    ...real,
    getTeamAccess: async () => ({
      access: {
        user: { id: 'own', name: 'Właściciel', role: 'client' },
        company: { id: 'B', name: 'TASK', nip: '1234567890' },
        membership: { id: 'cu-1', role: 'company_owner', permissions: null },
        isSuperAdmin: false,
        canManage: true,
      },
    }),
    trySendEmail: async (to: string[], subject: string, text: string) => {
      emails.push({ to, subject, text })
      return true
    },
  }
})
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 0 }))
vi.mock('@/lib/whatsapp/send', () => ({
  whatsappConfigured: () => true,
  sessionOpen: async () => false,
  sendWhatsAppText: async (o: { to: string; body: string }) => {
    whatsapp.push(o)
    return { ok: true, sid: 'SM1' }
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      let inserted: Record<string, unknown> | null = null
      const chain =
        (op: string) =>
        (...args: unknown[]) => {
          if (op === 'insert') {
            inserted = args[0] as Record<string, unknown>
            inserts.push({ table, row: inserted })
          }
          if (op === 'update') updates.push({ table, row: args[0] as Record<string, unknown> })
          return q
        }
      for (const op of [
        'select',
        'eq',
        'in',
        'is',
        'order',
        'limit',
        'update',
        'insert',
        'ilike',
        'gte',
        'maybeSingle',
        'single',
      ])
        q[op] = chain(op)
      q.then = (res: (v: unknown) => void) => {
        if (inserted) return res({ data: { id: 'new', ...inserted }, error: null })
        if (table === 'company_invitations') return res({ data: request, error: null })
        if (table === 'company_admin_events')
          return res({
            data: [
              {
                created_at: '2026-11-26T10:00:00Z',
                details: { email: 'nowy@x.pl', ip: '203.0.113.7', device: 'Chrome, Windows' },
              },
            ],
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
  updates.length = 0
  whatsapp.length = 0
  emails.length = 0
})

const post = (body: unknown) =>
  new NextRequest(new URL('/api/team/requests/r1', 'https://x'), {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

describe('Oczekująca osoba na liście „Osoby z dostępem”', () => {
  it('Zatwierdź: zaproszenie z zaznaczonymi dostępami, link tylko e-mailem, WhatsApp bez linku', async () => {
    const { POST } = await import('@/app/api/team/requests/[id]/route')
    const res = await POST(post({ action: 'approve', role: 'viewer', permissions: ['invoices'] }), {
      params: Promise.resolve({ id: 'r1' }),
    })
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.needsPassword).toBe(true)
    const inv = inserts.find(i => i.table === 'company_invitations')?.row
    expect(inv).toMatchObject({ kind: 'invite', email: 'nowy@x.pl', role: 'viewer', requester_name: 'Marian Nowy' })
    expect(updates.some(u => u.row.status === 'accepted')).toBe(true)
    expect(emails[0]?.text).toContain('Właściciel zatwierdził Twoją prośbę o dostęp')
    expect(whatsapp[0]).toMatchObject({ to: '+48500100200' })
    expect(whatsapp[0].body).toContain('Link do dołączenia wysłaliśmy na e-mail nowy@x.pl')
    expect(whatsapp[0].body).not.toContain('/join/')
    expect(json.whatsappSent).toBe(true)
  })

  it('Zgłoś nadużycie: usuwa z listy, zapisuje próbę z IP i urządzeniem, bez wiadomości do tej osoby', async () => {
    const { POST } = await import('@/app/api/team/requests/[id]/route')
    const res = await POST(post({ action: 'report', note: 'nie znam' }), { params: Promise.resolve({ id: 'r1' }) })
    expect((await res.json()).success).toBe(true)
    expect(updates.some(u => u.table === 'company_invitations' && u.row.status === 'rejected')).toBe(true)
    const ev = inserts.find(i => i.table === 'company_admin_events')?.row
    expect(ev).toMatchObject({ action: 'nip_attempt', company_id: 'B' })
    expect(ev?.details).toMatchObject({
      abuse_report: true,
      email: 'nowy@x.pl',
      ip: '203.0.113.7',
      device: 'Chrome, Windows',
      attempts: 1,
      note: 'nie znam',
    })
    expect(whatsapp).toHaveLength(0)
    expect(emails.some(e => e.to.includes('nowy@x.pl'))).toBe(false)
  })

  it('Odrzuć: osoba dostaje e-mail i WhatsApp, że nie przyznano dostępu – bez nazwy firmy', async () => {
    const { POST } = await import('@/app/api/team/requests/[id]/route')
    const res = await POST(post({ action: 'reject' }), { params: Promise.resolve({ id: 'r1' }) })
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(updates.some(u => u.table === 'company_invitations' && u.row.status === 'rejected')).toBe(true)
    const mail = emails.find(e => e.to.includes('nowy@x.pl'))
    expect(mail?.text).toContain('nie przyznał Ci dostępu')
    expect(mail?.text).toContain('NIP 1234567890')
    expect(mail?.text).not.toContain('TASK')
    expect(whatsapp[0]).toMatchObject({ to: '+48500100200' })
    expect(whatsapp[0].body).not.toContain('TASK')
    expect(json.emailSent).toBe(true)
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
  })
})
