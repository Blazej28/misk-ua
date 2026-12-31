/**
 * limit tokenów wyjścia w /api/ai-center/analyze. dzienny limit AI na firmę przed wywołaniem modelu.
 * Atrapy bazy (RPC ai_company_tokens_since) i modelu – bez sieci.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

let usedTokens: number | null = 0
let rpcError: string | null = null
const modelCalls: unknown[] = []

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    rpc: async (fn: string) => {
      if (fn !== 'ai_company_tokens_since') return { data: null, error: { message: 'brak' } }
      return rpcError ? { data: null, error: { message: rpcError } } : { data: usedTokens, error: null }
    },
    from: () => ({ insert: async () => ({ error: null }) }),
  }),
}))
vi.mock('@/lib/ai/private', () => ({
  generateText: async (opts: unknown) => {
    modelCalls.push(opts)
    return {
      text: '{"kind":"invoice","company_role":"buyer","confidence":0.5}',
      usage: { inputTokens: 1, outputTokens: 1 },
    }
  },
}))

import { aiBudgetExceeded, AiBudgetExceededError, AI_BUDGET_TEXT } from '@/lib/ai/budget'
import { generateTextTracked } from '@/lib/ai/tracked'
import { analyzeDocument } from '@/lib/documents/analyze'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

describe('dzienny limit AI firmy', () => {
  beforeEach(() => {
    usedTokens = 0
    rpcError = null
    modelCalls.length = 0
    delete process.env.AI_COMPANY_DAILY_TOKENS
  })

  it('poniżej limitu – wolno; od limitu – stop; bez firmy, z 0 = bez limitu, błąd odczytu nie blokuje', async () => {
    process.env.AI_COMPANY_DAILY_TOKENS = '1000'
    usedTokens = 999
    expect(await aiBudgetExceeded('c1')).toBe(false)
    usedTokens = 1000
    expect(await aiBudgetExceeded('c1')).toBe(true)
    expect(await aiBudgetExceeded(null)).toBe(false)
    rpcError = 'function does not exist'
    expect(await aiBudgetExceeded('c1')).toBe(false)
    rpcError = null
    process.env.AI_COMPANY_DAILY_TOKENS = '0'
    expect(await aiBudgetExceeded('c1')).toBe(false)
  })

  it('generateTextTracked: po przekroczeniu nie woła modelu (429)', async () => {
    usedTokens = 10_000_000
    await expect(
      generateTextTracked({ source: 'test', companyId: 'c1' }, { model: 'x', prompt: 'p' } as never),
    ).rejects.toBeInstanceOf(AiBudgetExceededError)
    expect(modelCalls).toHaveLength(0)
    usedTokens = 0
    await generateTextTracked({ source: 'test', companyId: 'c1' }, { model: 'x', prompt: 'p' } as never)
    expect(modelCalls).toHaveLength(1)
  })

  it('OCR dokumentu: po przekroczeniu „do weryfikacji” z komunikatem, bez wywołania modelu', async () => {
    usedTokens = 10_000_000
    const r = await analyzeDocument({
      file: { bytes: png, mime: 'image/png', name: 'faktura.png' },
      company: { name: 'Firma Syntetyczna', nip: '5260250274' },
      companyId: 'c1',
    })
    expect(r.verification).toBe('to_verify')
    expect(r.note).toBe(AI_BUDGET_TEXT)
    expect(modelCalls).toHaveLength(0)
  })
})

describe('/api/ai-center/analyze z limitem wyjścia', () => {
  const src = readFileSync(path.resolve(__dirname, '../app/api/ai-center/analyze/route.ts'), 'utf8')
  it('każde wywołanie modelu ma maxOutputTokens i abortSignal, trasa ma maxDuration i limit firmy', () => {
    const calls = src.split('await generateText(').slice(1)
    expect(calls.length).toBeGreaterThanOrEqual(3)
    for (const c of calls) {
      const head = c.slice(0, c.indexOf('messages:'))
      expect(head).toMatch(/maxOutputTokens:/)
      expect(head).toMatch(/abortSignal:/)
    }
    expect(src).toMatch(/export const maxDuration = \d+/)
    expect(src).toMatch(/aiBudgetExceededLimit\(__g\.companyId\)/)
  })
})

describe('/api/tax-form-analysis: analiza AI w dziennym budżecie firmy i z limitem na osobę (audyt 16.12, A3-02)', () => {
  const src = readFileSync(path.resolve(__dirname, '../app/api/tax-form-analysis/route.ts'), 'utf8')
  it('model tylko przez generateTextTracked (assertAiBudget) i keyRateLimited, bez surowego generateText', () => {
    expect(src).not.toMatch(/await generateText\(/)
    expect(src).toMatch(/generateTextTracked\(/)
    expect(src).toMatch(/keyRateLimited\('tax-form-ai'/)
    expect(src).toMatch(/maxOutputTokens/)
  })
})

describe('/api/client-comm/ai-draft: szkic wiadomości AI w dziennym budżecie firmy (audyt 16.12, A3-03)', () => {
  it('model przez generateTextTracked, przekroczenie = 429', () => {
    const src = readFileSync(path.resolve(__dirname, '../app/api/client-comm/ai-draft/route.ts'), 'utf8')
    expect(src).not.toMatch(/await generateText\(/)
    expect(src).toMatch(/generateTextTracked\(/)
    expect(src).toMatch(
      /AiBudgetExceededError\) return NextResponse\.json\(\{ error: e\.message \}, \{ status: 429 \}\)/,
    )
  })
})
