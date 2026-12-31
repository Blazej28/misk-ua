import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// rejestracja zawsze z kodem e-mail; niepotwierdzona firma nie wysyła do kontrahentów
// i nie zaprasza osób (firmy „legacy” działają bez zmian)
type Company = {
  id: string
  name: string
  nip: string | null
  is_demo: boolean
  owner_verified_at: string | null
  owner_verified_method: string | null
  owner_verified_note: null
}
const companies: Record<string, Company> = {
  nowa: {
    id: 'nowa',
    name: 'Nowa',
    nip: '5272000000',
    is_demo: false,
    owner_verified_at: null,
    owner_verified_method: null,
    owner_verified_note: null,
  },
  stara: {
    id: 'stara',
    name: 'Stara',
    nip: '1132853869',
    is_demo: false,
    owner_verified_at: '2026-01-01',
    owner_verified_method: 'legacy',
    owner_verified_note: null,
  },
}
const inserts: string[] = []
let emailOn = false
const sent: unknown[] = []

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      let id = ''
      const q: Record<string, unknown> = {}
      for (const k of ['select', 'in', 'is', 'ilike', 'limit', 'order', 'neq', 'gte']) q[k] = () => q
      q.eq = (k: string, v: string) => ((id = k === 'id' ? v : id), q)
      q.maybeSingle = async () => ({ data: table === 'companies' ? (companies[id] ?? null) : null, error: null })
      q.insert = (row: unknown) => (
        inserts.push(table),
        Object.assign(Promise.resolve({ error: null }), {
          select: () => ({ single: async () => ({ data: { id: 'x' }, error: null }) }),
          row,
        })
      )
      q.then = (res: (v: unknown) => void) => res({ data: [], error: null, count: 0 })
      return q
    },
  }),
}))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => emailOn,
  sendEmail: async (m: unknown) => (sent.push(m), { id: 'm1' }),
  textToHtml: (t: string) => t,
}))
vi.mock('@/lib/team-server', async orig => ({
  ...((await orig()) as object),
  getTeamAccess: async (companyId: string) => ({
    access: {
      company: { id: companyId, name: 'X' },
      user: { id: 'u1', email: 'o@t' },
      canManage: true,
      isSuperAdmin: false,
    },
  }),
}))

import { unverifiedBlock } from '@/lib/company-verify/server'
import { sendInvoiceMessage } from '@/lib/invoicing/invoice-email'
import { POST as invite } from '@/app/api/team/invitations/route'
import { POST as register } from '@/app/api/auth/register/route'
import { CV_T } from '@/lib/company-verify/texts'

const json = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as never

beforeEach(() => {
  inserts.length = 0
  sent.length = 0
  emailOn = false
})

describe('rejestracja bez działającej wysyłki e-maili', () => {
  it.skipIf(IS_UA)('odmowa 503 z jasnym komunikatem, bez zakładania konta', async () => {
    const res = await register(
      json('http://x/api/auth/register', {
        name: 'Jan',
        email: 'jan@example.com',
        password: 'Haslo-12345',
        companyName: 'Nowa',
        nip: '5272000000',
        role: 'owner',
      }),
    )
    expect(res.status).toBe(503)
    expect((await res.json()).error).toMatch(/Rejestracja jest chwilowo niedostępna/)
    expect(inserts).not.toContain('users')
  })
})

describe('miękkie blokady niepotwierdzonej firmy', () => {
  it.skipIf(IS_UA)('niepotwierdzona firma: blokada wysyłki i zaproszeń; legacy i superadmin bez blokady', async () => {
    expect(await unverifiedBlock('nowa', 'send')).toBe(CV_T.blockedSend)
    expect(await unverifiedBlock('nowa', 'invite')).toBe(CV_T.blockedInvite)
    expect(await unverifiedBlock('stara', 'send')).toBeNull()
    expect(await unverifiedBlock('nowa', 'invite', { isSuperAdmin: true })).toBeNull()
  })
  it.skipIf(IS_UA)('faktura e-mailem do kontrahenta z niepotwierdzonej firmy nie wychodzi', async () => {
    emailOn = true
    const r = await sendInvoiceMessage({
      invoice: { id: 'i1', company_id: 'nowa', number: 'FV/1' } as never,
      kind: 'invoice',
      to: ['kontrahent@example.com'],
      subject: 'Faktura',
      body: 'W załączeniu',
      link: 'https://x/f/t',
    })
    expect(r).toEqual({ ok: false, error: CV_T.blockedSend })
    expect(sent).toHaveLength(0)
  })
  it.skipIf(IS_UA)('zaproszenie osoby do niepotwierdzonej firmy → 403', async () => {
    const res = await invite(
      json('http://x/api/team/invitations', { companyId: 'nowa', email: 'k@example.com', role: 'accountant' }),
    )
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe(CV_T.blockedInvite)
  })
})
