import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Atrapa bazy: firma o NIP 14360570 należy do „own”; zapisujemy wszystkie inserty
const inserts: { table: string; row: Record<string, unknown> }[] = []
let me: { id: string; role: string; email: string; name: string } | null = null
const companies = [{ id: 'B', name: 'TASK sp. z o.o.', nip: '14360570', created_at: '2026-01-01', deleted_at: null }]
const memberships = [
  {
    id: 'cu-1',
    user_id: 'own',
    company_id: 'B',
    role: 'company_owner',
    users: { id: 'own', email: 'own@x.pl', phone: null },
  },
]

vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false, sendEmail: async () => ({}), textToHtml: () => '' }))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 0 }))
// Rejestracja zawsze wymaga kodu z e-maila: kod „123456” uznajemy za poprawny
vi.mock('@/lib/auth/email-code', () => ({
  emailCodesAvailable: () => true,
  requestEmailCode: async () => ({ ok: true }),
  verifyEmailCode: async () => ({ ok: true, id: 'code-1' }),
  markEmailCodeUsed: async () => undefined,
}))
vi.mock('@/lib/security/ip-rate-limit', async orig => ({
  ...((await orig()) as object),
  ipRateLimited: async () => false,
}))
vi.mock('@/lib/whatsapp/send', () => ({
  whatsappConfigured: () => false,
  sessionOpen: async () => false,
  sendWhatsAppText: async () => ({ ok: false }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      let inserted: Record<string, unknown> | null = null
      const chain =
        (op: string) =>
        (...args: unknown[]) => {
          if (op === 'eq') f[args[0] as string] = args[1]
          if (op === 'insert') {
            inserted = args[0] as Record<string, unknown>
            inserts.push({ table, row: inserted })
          }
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
        if (table === 'companies') return res({ data: companies.filter(c => !f.nip || c.nip === f.nip), error: null })
        if (table === 'company_users')
          return res({
            data: memberships.filter(
              m => (!f.user_id || m.user_id === f.user_id) && (!f.company_id || m.company_id === f.company_id),
            ),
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
  new NextRequest(new URL(url, 'https://x'), {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

describe('NIP firmy, która już jest w systemie', () => {
  it('dodanie firmy z cudzym NIP: informacja + wpis dla superadmina, bez prośby i bez dostępu', async () => {
    me = { id: 'emp', role: 'client', email: 'emp@x.pl', name: 'Pracownik' }
    const { POST } = await import('@/app/api/company/route')
    const res = await POST(post('/api/company', { name: 'TASK', nip: '14360570', userId: 'emp' }))
    const json = await res.json()
    expect(res.status).toBe(409)
    expect(json.nipExists).toBe(true)
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
    expect(inserts.some(i => i.table === 'companies')).toBe(false)
    expect(inserts.some(i => i.table === 'company_invitations')).toBe(false)
    expect(inserts.find(i => i.table === 'company_admin_events')?.row).toMatchObject({
      action: 'nip_attempt',
      company_id: 'B',
    })
  })

  it('rejestracja z cudzym NIP: bez błędu, bez konta, automatyczne zgłoszenie do właściciela i superadmina', async () => {
    me = null
    const { POST } = await import('@/app/api/auth/register/route')
    const res = await POST(
      post('/api/auth/register', {
        name: 'Wspólnik',
        email: 'w@x.pl',
        password: 'haslo12345',
        emailCode: '123456',
        companyName: 'TASK',
        nip: '14360570',
        role: 'owner',
      }),
    )
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.nipExists).toBe(true)
    expect(json.company).toBeUndefined()
    expect(inserts.some(i => i.table === 'users')).toBe(false)
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
    // od razu na liście „Osoby z dostępem” jako oczekująca – bez konta, bez dostępu
    expect(inserts.find(i => i.table === 'company_invitations')?.row).toMatchObject({
      company_id: 'B',
      kind: 'request',
      email: 'w@x.pl',
      user_id: null,
      requester_name: 'Wspólnik',
    })
    expect(inserts.find(i => i.table === 'company_admin_events')?.row).toMatchObject({
      action: 'nip_attempt',
      company_nip: '14360570',
    })
    expect(json.notified).toBe(true)
    expect(inserts.some(i => i.table === 'client_notifications' && i.row.company_id === 'B')).toBe(true)
  })

  it('formularz rejestracji (bez logowania): tylko „jest w MiSK”, właściciel nic jeszcze nie dostaje', async () => {
    me = null
    const { POST } = await import('@/app/api/auth/check-nip/route')
    const res = await POST(
      post('/api/auth/check-nip', { nip: '14360570', name: 'Ktoś', email: 'k@x.pl', message: 'Kliknij link' }),
    )
    expect(await res.json()).toEqual({ success: true, exists: true, nip: '14360570', notified: false })
    expect(inserts).toHaveLength(0)
  })

  it('sprawdzenie NIP po zalogowaniu: zgłoszenie z IP i urządzeniem, bez nazwy firmy', async () => {
    me = { id: 'emp', role: 'client', email: 'p@x.pl', name: 'Pracownik' }
    const { POST } = await import('@/app/api/auth/check-nip/route')
    const req = new NextRequest(new URL('/api/auth/check-nip', 'https://x'), {
      method: 'POST',
      body: JSON.stringify({ nip: '14360570', name: 'Pracownik', email: 'p@x.pl', phone: '+48500100200' }),
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.7, 10.0.0.1',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
      },
    })
    const res = await POST(req)
    const json = await res.json()
    expect(json).toMatchObject({ exists: true, notified: true })
    expect(JSON.stringify(json)).not.toContain('TASK')
    const ev = inserts.find(i => i.table === 'company_admin_events')
    expect(ev?.row.details).toMatchObject({
      email: 'p@x.pl',
      phone: '+48500100200',
      ip: '203.0.113.7',
      device: 'Chrome, Windows',
    })
    expect(inserts.some(i => i.table === 'users' || i.table === 'company_users')).toBe(false)
  })

  it('sprawdzenie wolnego NIP: exists=false i nic nie zapisuje', async () => {
    const { POST } = await import('@/app/api/auth/check-nip/route')
    const res = await POST(post('/api/auth/check-nip', { nip: '9999999999' }))
    expect(await res.json()).toMatchObject({ exists: false })
    expect(inserts).toHaveLength(0)
  })

  it('rejestracja z cudzym NIP i przyciskiem „wyślij prośbę”: konto bez firmy + prośba, bez company_users', async () => {
    me = null
    const { POST } = await import('@/app/api/auth/register/route')
    const res = await POST(
      post('/api/auth/register', {
        name: 'Wspólnik',
        email: 'w@x.pl',
        password: 'haslo12345',
        emailCode: '123456',
        companyName: 'TASK',
        nip: '14360570',
        role: 'owner',
        existingNipAction: 'request',
      }),
    )
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.joinRequestSent).toBe(true)
    expect(json.companyId).toBeNull()
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
    expect(inserts.some(i => i.table === 'companies')).toBe(false)
    expect(inserts.find(i => i.table === 'users')?.row.role).toBe('client')
    expect(inserts.some(i => i.table === 'company_invitations' && i.row.company_id === 'B')).toBe(true)
    expect(
      inserts.some(
        i => i.table === 'company_admin_events' && (i.row.details as { join_requested: boolean }).join_requested,
      ),
    ).toBe(true)
  })

  it('„Kim jesteś w tej firmie?”: funkcja i wiadomość trafiają do prośby i do dziennika', async () => {
    me = { id: 'emp', role: 'client', email: 'z@x.pl', name: 'Jan Zarząd' }
    const { POST } = await import('@/app/api/auth/check-nip/route')
    const res = await POST(
      post('/api/auth/check-nip', {
        nip: '14360570',
        name: 'Jan Zarząd',
        email: 'z@x.pl',
        position: 'Członek zarządu',
        message: 'Proszę o dostęp',
      }),
    )
    expect(await res.json()).toMatchObject({ exists: true, notified: true })
    expect(inserts.find(i => i.table === 'company_invitations')?.row).toMatchObject({
      kind: 'request',
      email: 'z@x.pl',
      requester_position: 'Członek zarządu',
      message: 'Proszę o dostęp',
    })
    expect((inserts.find(i => i.table === 'company_admin_events')?.row.details as { position?: string }).position).toBe(
      'Członek zarządu',
    )
    expect(inserts.some(i => i.table === 'company_users')).toBe(false)
  })
})
