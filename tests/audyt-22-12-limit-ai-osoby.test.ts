/** Audyt 360° z 22.12.2026, S04 (R26–R27): użycia AI bez firmy (konto prywatne) mają własny dzienny limit osoby. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

let accountUsd = 0
let reservation: { data: unknown; error: { code?: string; message: string } | null }
let modelFails = false
const log: string[] = []
const rpcArgs: Record<string, unknown>[] = []

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'reserve_ai_user_budget') {
        log.push('rezerwacja')
        rpcArgs.push(args)
        return reservation
      }
      return { data: fn === 'ai_account_cost_usd_since' ? accountUsd : 0, error: null }
    },
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        log.push(`${table}:${row.source}:${row.user_id}`)
        return { error: null }
      },
      delete: () => ({
        eq: async (_k: string, id: string) => {
          log.push(`zwolniono:${id}`)
          return { error: null }
        },
      }),
    }),
  }),
}))
vi.mock('@/lib/ai/private', () => ({
  generateText: async () => {
    log.push('model')
    if (modelFails) throw new Error('model')
    return { text: '', usage: { inputTokens: 10, outputTokens: 5 } }
  },
}))

import {
  AI_USER_BUDGET_TEXT,
  AI_USER_BUSY_TEXT,
  aiBudgetExceededLimit,
  resetAiBudgetCache,
  UNREADABLE_ALLOWANCE,
} from '@/lib/ai/budget'
import { generateTextTracked } from '@/lib/ai/tracked'

const ask = (meta: { source: string; companyId?: string; userId?: string }) =>
  generateTextTracked(meta, { model: 'x', prompt: 'p' } as never)
const priv = { source: 'personal_receipt', userId: 'u1' }

beforeEach(() => {
  accountUsd = 0
  reservation = { data: [{ reservation_id: 'r1', reason: 'ok' }], error: null }
  modelFails = false
  log.length = 0
  rpcArgs.length = 0
  delete process.env.AI_USER_DAILY_USD
  resetAiBudgetCache()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('S04: limit AI osoby bez firmy', () => {
  it('R26: firma nadal ma limit konta Właściciela, bez rezerwacji osoby', async () => {
    accountUsd = 20
    expect(await aiBudgetExceededLimit('c1')).toBe('account')
    accountUsd = 0
    await ask({ source: 'documents', companyId: 'c1', userId: 'u1' })
    expect(log).not.toContain('rezerwacja')
  })

  it('R27: konto prywatne rezerwuje limit przed modelem i zwalnia go po zapisaniu kosztu', async () => {
    await ask(priv)
    expect(log).toEqual(['rezerwacja', 'model', 'ai_token_usage:personal_receipt:u1', 'zwolniono:r1'])
    expect(rpcArgs[0]).toMatchObject({ p_user_id: 'u1', p_limit_usd: 10 })
  })

  it('limit wykorzystany albo za dużo naraz → model nie jest wołany, własny komunikat', async () => {
    reservation = { data: [{ reservation_id: null, reason: 'limit' }], error: null }
    await expect(ask(priv)).rejects.toThrow(AI_USER_BUDGET_TEXT)
    reservation = { data: [{ reservation_id: null, reason: 'busy' }], error: null }
    await expect(ask(priv)).rejects.toThrow(AI_USER_BUSY_TEXT)
    expect(log).not.toContain('model')
  })

  it('błąd modelu też zwalnia rezerwację', async () => {
    modelFails = true
    await expect(ask(priv)).rejects.toThrow('model')
    expect(log.at(-1)).toBe('zwolniono:r1')
  })

  it('AI_USER_DAILY_USD=0 i brak migracji = bez limitu osoby; awaria bazy przepuszcza tylko ograniczoną pulę', async () => {
    process.env.AI_USER_DAILY_USD = '0'
    await ask(priv)
    expect(log).not.toContain('rezerwacja')
    delete process.env.AI_USER_DAILY_USD
    reservation = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
    await ask(priv)
    reservation = { data: null, error: { message: 'timeout' } }
    for (let i = 0; i < UNREADABLE_ALLOWANCE; i++) await ask(priv)
    await expect(ask(priv)).rejects.toThrow()
  })
})
