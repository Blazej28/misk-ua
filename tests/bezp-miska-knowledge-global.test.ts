import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient, log } from './bezpieczenstwo/fakedb'

let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))

const ID = '11111111-2222-3333-4444-555555555555'
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  log.length = 0
  store.ai_assistant_answers = [
    {
      id: ID,
      company_id: 'X',
      user_id: 'ux',
      question: 'Czy mogę zapłacić 48 000 zł firmie Kowalski Budowa za fakturę FV/12/2026 gotówką?',
      channel: 'app',
      phone: null,
      admin_reply: null,
    },
  ]
})

const post = async (body: Record<string, unknown>) => {
  const { POST } = await import('@/app/api/nimda/si-msk/route')
  return POST(new NextRequest(new URL('https://x/api/nimda/si-msk'), { method: 'POST', body: JSON.stringify(body) }))
}

describe('„Zapamiętaj dla wszystkich” nie przenosi danych firmy do innych firm', () => {
  it('pytanie z numerem dokumentu zostaje wiedzą tylko tej firmy', async () => {
    me = { id: 'sa', role: 'super_admin', email: 's@x', name: 'SA' }
    const res = await post({
      id: ID,
      reply: 'Nie, limit płatności gotówkowej to 15 000 zł.',
      remember: 'all',
      remember_only: true,
    })
    expect(res.status).toBe(200)
    expect(store.miska_knowledge?.[0]?.company_id).toBe('X')
  })
  it('ogólne pytanie bez danych osobowych dalej trafia do wiedzy wspólnej', async () => {
    store.ai_assistant_answers[0].question = 'Jaki jest limit płatności gotówkowej między firmami?'
    me = { id: 'sa', role: 'super_admin', email: 's@x', name: 'SA' }
    const res = await post({ id: ID, reply: 'Limit to 15 000 zł.', remember: 'all', remember_only: true })
    expect(res.status).toBe(200)
    expect(store.miska_knowledge?.[0]?.company_id).toBeNull()
  })
})
