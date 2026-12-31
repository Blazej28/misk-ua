import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

/** Audyt SEC-28: równoległe porady i wywołania przerwane w trakcie nie omijają liczników kosztu AI. */
type Step = { usage: { inputTokens: number; outputTokens: number } }
const h = vi.hoisted(() => ({
  db: null as unknown as ChaosDb,
  model: vi.fn(async (_o: { onStepFinish?: (s: unknown) => unknown }): Promise<unknown> => ({})),
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/session', () => ({
  getSession: async () => null,
  getSessionUser: async () => ({ id: 'u1', role: 'client', name: 'Jan', email: 'j@t' }),
}))
vi.mock('@/lib/ai/private', () => ({ generateText: h.model }))

import { generateTextTracked } from '@/lib/ai/tracked'
import { saveStepUsage } from '@/lib/si-msk/usage'
import { stepUsage } from '@/lib/ai/step-usage'
import { AI_USER_BUDGET_TEXT } from '@/lib/ai/budget'

const step = (inputTokens: number, outputTokens: number): Step => ({ usage: { inputTokens, outputTokens } })
let reservation = { reservation_id: 'r1' as string | null, reason: 'ok' }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  reservation = { reservation_id: 'r1', reason: 'ok' }
  h.db = new ChaosDb()
  h.db.defineRpc('reserve_ai_user_budget', () => [reservation])
  h.db.tables.company_formations = [
    { id: 'w1', user_id: 'u1', status: 'draft', data: {}, ai_advice: null, created_at: '2026-12-01T00:00:00Z' },
  ]
  h.model.mockReset()
  h.model.mockImplementation(async () => ({ output: { summary: 'rada' }, usage: step(100, 50).usage }))
})

describe('wywołanie przerwane po kilku krokach', () => {
  it('generateTextTracked zapisuje zużycie ukończonych kroków i oddaje błąd', async () => {
    const own = vi.fn()
    h.model.mockImplementation(async o => {
      await o.onStepFinish?.(step(1000, 200))
      await o.onStepFinish?.(step(500, 100))
      throw new Error('przerwane')
    })
    const call = generateTextTracked({ source: 'x', userId: 'u1' }, {
      model: 'm',
      prompt: 'p',
      onStepFinish: own,
    } as never)
    await expect(call).rejects.toThrow('przerwane')
    expect(own).toHaveBeenCalledTimes(2)
    expect(h.db.rows('ai_token_usage')).toHaveLength(1)
    expect(h.db.rows('ai_token_usage')[0]).toMatchObject({ user_id: 'u1', input_tokens: 1500, output_tokens: 300 })
  })

  it('błąd bez ukończonego kroku nic nie zapisuje, a udane wywołanie liczy się raz', async () => {
    h.model.mockRejectedValueOnce(new Error('x'))
    await expect(generateTextTracked({ source: 'x' }, { model: 'm', prompt: 'p' } as never)).rejects.toThrow('x')
    expect(h.db.rows('ai_token_usage')).toEqual([])
    h.model.mockImplementation(async o => {
      await o.onStepFinish?.(step(10, 5))
      return { totalUsage: step(10, 5).usage }
    })
    await generateTextTracked({ source: 'x' }, { model: 'm', prompt: 'p' } as never)
    expect(h.db.rows('ai_token_usage')).toHaveLength(1)
  })

  it('pytanie do MiSKi: zużycie i koszt kroków trafiają do wiersza pytania', async () => {
    h.db.tables.ai_assistant_usage = [{ id: 'q1' }]
    const done = stepUsage()
    await saveStepUsage(h.db as never, 'q1', 'anthropic/claude-sonnet-5', done)
    expect(h.db.rows('ai_assistant_usage')[0]).toEqual({ id: 'q1' })
    done.add({ ...step(1000, 200), providerMetadata: { gateway: { cost: '0.01' } } })
    done.add({ ...step(500, 100), providerMetadata: { gateway: { cost: '0.02' } } })
    await saveStepUsage(h.db as never, 'q1', 'anthropic/claude-sonnet-5', done)
    expect(h.db.rows('ai_assistant_usage')[0]).toMatchObject({ input_tokens: 1500, output_tokens: 300, cost_usd: 0.03 })
  })
})
