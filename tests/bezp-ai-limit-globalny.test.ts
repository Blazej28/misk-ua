/**
 * Audyt C-04 / AIP-002: globalny dzienny limit AI MiSK (suma wszystkich firm i kosztu platformy),
 * także dla wywołań bez firmy (Kompendium, Pisma do urzędów). Atrapy bazy i modelu – bez sieci.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

let companyTokens: number = 0
let globalTokens: number = 0
let globalError: { code?: string; message: string } | null = null
let globalThrows = false
const rpcCalls: string[] = []
const modelCalls: unknown[] = []

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    rpc: async (fn: string) => {
      rpcCalls.push(fn)
      if (fn === 'ai_company_tokens_since') return { data: companyTokens, error: null }
      if (fn === 'ai_global_cost_usd_since') {
        if (globalThrows) throw new Error('timeout')
        return globalError ? { data: null, error: globalError } : { data: globalTokens, error: null }
      }
      return { data: null, error: { message: 'brak' } }
    },
    from: () => ({ insert: async () => ({ error: null }) }),
  }),
}))
vi.mock('@/lib/ai/private', () => ({
  generateText: async (opts: unknown) => {
    modelCalls.push(opts)
    return { text: 'ok', usage: { inputTokens: 1, outputTokens: 1 } }
  },
}))

import {
  aiBudgetExceeded,
  aiBudgetExceededLimit,
  AiBudgetExceededError,
  AI_BUDGET_TEXT,
  AI_GLOBAL_BUDGET_TEXT,
  DEFAULT_AI_GLOBAL_DAILY_USD,
  resetAiBudgetCache,
} from '@/lib/ai/budget'
import { generateTextTracked } from '@/lib/ai/tracked'

describe('globalny dzienny limit AI MiSK (C-04)', () => {
  beforeEach(() => {
    companyTokens = 0
    globalTokens = 0
    globalError = null
    globalThrows = false
    rpcCalls.length = 0
    modelCalls.length = 0
    delete process.env.AI_COMPANY_DAILY_TOKENS
    delete process.env.AI_GLOBAL_DAILY_USD
    resetAiBudgetCache?.()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('wywołanie bez firmy (Kompendium, Pisma) podlega limitowi globalnemu', async () => {
    globalTokens = 10_000_000_000
    expect(await aiBudgetExceeded(null)).toBe(true)
    expect(rpcCalls).toContain('ai_global_cost_usd_since')
  })

  it('domyślnie 50 USD na dobę; poniżej wolno, od limitu stop – także dla firmy z wolnym limitem', async () => {
    expect(DEFAULT_AI_GLOBAL_DAILY_USD).toBe(50)
    globalTokens = 49.99
    expect(await aiBudgetExceeded('c1', 1_000_000)).toBe(false)
    globalTokens = 50
    expect(await aiBudgetExceededLimit('c1', 2_000_000)).toBe('global')
    companyTokens = 5_000_000
    expect(await aiBudgetExceededLimit('c1', 3_000_000)).toBe('company')
  })

  it('AI_GLOBAL_DAILY_USD ustawia limit, 0 = bez limitu globalnego', async () => {
    process.env.AI_GLOBAL_DAILY_USD = '1000'
    globalTokens = 1000
    expect(await aiBudgetExceeded(null, 1_000_000)).toBe(true)
    process.env.AI_GLOBAL_DAILY_USD = '0'
    expect(await aiBudgetExceeded(null, 2_000_000)).toBe(false)
  })

  it('generateTextTracked bez firmy: po przekroczeniu nie woła modelu, komunikat o limicie MiSK', async () => {
    globalTokens = 60_000_000
    const p = generateTextTracked({ source: 'kompendium-odpowiedz', companyId: null }, {
      model: 'x',
      prompt: 'p',
    } as never)
    await expect(p).rejects.toBeInstanceOf(AiBudgetExceededError)
    await expect(p).rejects.toThrow(AI_GLOBAL_BUDGET_TEXT)
    expect(AI_GLOBAL_BUDGET_TEXT).toBe('Dzienny limit AI w MiSK został wykorzystany – spróbuj później')
    expect(AI_GLOBAL_BUDGET_TEXT).not.toBe(AI_BUDGET_TEXT)
    expect(modelCalls).toHaveLength(0)
  })

  it('błąd odczytu sumy globalnej nie blokuje AI (fail-open), ale trafia do logu; brak funkcji = ostrzeżenie', async () => {
    globalError = { message: 'connection refused' }
    expect(await aiBudgetExceeded(null, 1_000_000)).toBe(false)
    expect(console.error).toHaveBeenCalled()
    globalError = null
    globalThrows = true
    expect(await aiBudgetExceeded(null, 2_000_000)).toBe(false)
    globalThrows = false
    globalError = { code: 'PGRST202', message: 'Could not find the function public.ai_global_cost_usd_since' }
    expect(await aiBudgetExceeded('c1', 3_000_000)).toBe(false)
    expect(console.warn).toHaveBeenCalled()
  })
})
