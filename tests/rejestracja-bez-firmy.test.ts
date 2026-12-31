import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Atrapa bazy: zapis właściciela w firmie (company_users) można zepsuć
let failLink = false
const rows: Record<string, Record<string, unknown>[]> = {}

vi.mock('next/server', async orig => ({ ...((await orig()) as object), after: () => undefined }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false, sendEmail: async () => ({}), textToHtml: () => '' }))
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
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      let result: { data: unknown; error: unknown } = { data: [], error: null }
      let deleting = false
      const q: Record<string, unknown> = {}
      for (const op of ['select', 'in', 'is', 'order', 'limit', 'update', 'ilike', 'gte', 'upsert', 'maybeSingle'])
        q[op] = () => q
      q.single = () => q
      q.insert = (row: Record<string, unknown>) => {
        if (table === 'company_users' && failLink) result = { data: null, error: { message: 'zerwane połączenie' } }
        else {
          ;(rows[table] ??= []).push(row)
          result = { data: row, error: null }
        }
        return q
      }
      q.delete = () => {
        deleting = true
        return q
      }
      q.eq = (col: string, val: unknown) => {
        if (deleting) rows[table] = (rows[table] ?? []).filter(r => r[col] !== val)
        return q
      }
      q.then = (res: (v: unknown) => void) => res(result)
      return q
    },
  }),
}))

beforeEach(() => {
  for (const k of Object.keys(rows)) delete rows[k]
})

const register = async () => {
  const { POST } = await import('@/app/api/auth/register/route')
  return POST(
    new NextRequest(new URL('/api/auth/register', 'https://x'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Jan Testowy',
        email: 'jan@x.pl',
        password: 'haslo12345',
        emailCode: '123456',
        companyName: 'Testowa',
        nip: '1234563214',
        role: 'owner',
      }),
    }),
  )
}

describe('rejestracja: konto nigdy nie zostaje bez firmy', () => {
  it('zapis właściciela się nie udał: firma i konto cofnięte, osoba widzi błąd', async () => {
    failLink = true
    const res = await register()
    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain('konto nie powstało')
    expect(rows.companies).toEqual([])
    expect(rows.users).toEqual([])
  })

  it('wszystko się zapisało: konto, firma i właściciel', async () => {
    failLink = false
    const res = await register()
    expect(res.status).toBe(200)
    expect(rows.users).toHaveLength(1)
    expect(rows.companies).toHaveLength(1)
    expect(rows.company_users).toMatchObject([{ company_id: rows.companies[0].id, user_id: rows.users[0].id }])
  })
})
