import { describe, it, expect, vi, beforeEach } from 'vitest'

const calls: unknown[] = []
let failFirstWith: Error | null = null
vi.mock('ai', () => ({
  generateText: vi.fn(async (opts: unknown) => {
    calls.push(opts)
    if (failFirstWith && calls.length === 1) throw failFirstWith
    return { text: 'ok' }
  }),
}))

import { generateText, withAiPrivacy, withThinkingRoom, THINKING_ROOM, isZdrUnavailable } from '@/lib/ai/private'

describe('prywatność zapytań AI', () => {
  beforeEach(() => {
    calls.length = 0
    failFirstWith = null
    delete process.env.AI_ZDR_STRICT
  })

  it('każde zapytanie ma ZDR i zakaz trenowania', async () => {
    await generateText({ model: 'anthropic/claude-haiku-5.5', prompt: 'x' })
    expect(calls).toHaveLength(1)
    expect((calls[0] as { providerOptions: unknown }).providerOptions).toEqual({
      gateway: { zeroDataRetention: true, disallowPromptTraining: true },
    })
  })

  it('zachowuje inne ustawienia bramki i dostawców', () => {
    const o = withAiPrivacy({ providerOptions: { gateway: { order: ['anthropic'] }, anthropic: { foo: 1 } } })
    expect(o.providerOptions).toEqual({
      gateway: { order: ['anthropic'], zeroDataRetention: true, disallowPromptTraining: true },
      anthropic: { foo: 1 },
    })
  })

  it('gdy ZDR niedostępne, ponawia bez ZDR, ale nadal bez trenowania', async () => {
    failFirstWith = new Error('Zero Data Retention (ZDR) requires a paid account.')
    const r = await generateText({ model: 'anthropic/claude-haiku-5.5', prompt: 'x' })
    expect(r.text).toBe('ok')
    expect(calls).toHaveLength(2)
    expect((calls[1] as { providerOptions: unknown }).providerOptions).toEqual({
      gateway: { zeroDataRetention: false, disallowPromptTraining: true },
    })
  })

  it('w trybie ścisłym nie ponawia', async () => {
    process.env.AI_ZDR_STRICT = '1'
    failFirstWith = new Error('no_zdr_providers_available')
    await expect(generateText({ model: 'm', prompt: 'x' })).rejects.toThrow()
    expect(calls).toHaveLength(1)
  })

  it('inne błędy nie powodują ponowienia', async () => {
    failFirstWith = new Error('timeout')
    await expect(generateText({ model: 'm', prompt: 'x' })).rejects.toThrow('timeout')
    expect(isZdrUnavailable(new Error('rate limit'))).toBe(false)
  })
})

describe('zapas na myślenie modelu', () => {
  it('Claude 5.x dostaje zapas ponad limit odpowiedzi', async () => {
    calls.length = 0
    failFirstWith = null
    await generateText({ model: 'anthropic/claude-sonnet-5.5', prompt: 'x', maxOutputTokens: 700 })
    expect((calls[0] as { maxOutputTokens: number }).maxOutputTokens).toBe(700 + THINKING_ROOM)
  })
  it('inne modele i brak limitu bez zmian', () => {
    expect(withThinkingRoom({ model: 'openai/gpt-4o', maxOutputTokens: 500 }).maxOutputTokens).toBe(500)
    expect(withThinkingRoom({ model: 'anthropic/claude-haiku-5.5' })).toEqual({ model: 'anthropic/claude-haiku-5.5' })
  })
})
