import { beforeEach, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

/** Odpowiedź na pismo kontrahenta też wychodzi mailem na dowolny adres, więc liczy się do dziennego limitu firmy. */
const state = { limited: false, sent: 0 }
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({
    access: { user: { id: 'u', name: 'U', email: 'u@x.test' }, role: 'company_owner', permissions: ['finance'] },
  }),
}))
vi.mock('@/lib/security/ip-rate-limit', () => ({ keyRateLimited: async () => state.limited }))
vi.mock('@/lib/salda/server', () => ({
  BalanceError: class extends Error {},
  replyToRequest: async () => (state.sent++, { row: {}, emailError: null }),
  sendRequest: async () => (state.sent++, {}),
}))

import { POST } from '@/app/api/potwierdzenia-sald/route'

const post = (body: object) =>
  POST({
    json: async () => ({ company_id: 'A', date: '2026-01-31', party_name: 'Obcy', email: 'k@y.test', ...body }),
  } as unknown as NextRequest)

beforeEach(() => Object.assign(state, { limited: false, sent: 0 }))

it('po wyczerpaniu limitu odpowiedź nie wychodzi mailem, ale nadal można ją wydrukować', async () => {
  expect((await post({ action: 'reply', side: 'zero', send: true })).status).toBe(200)
  state.limited = true
  expect((await post({ action: 'reply', side: 'zero', send: true })).status).toBe(429)
  expect((await post({ action: 'send', party_key: 'x', channel: 'email' })).status).toBe(429)
  expect(state.sent).toBe(1)
  expect((await post({ action: 'reply', side: 'zero' })).status).toBe(200)
})
