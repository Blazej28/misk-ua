import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ai/private', () => ({
  generateText: vi.fn(async () => ({ text: 'x', totalUsage: { inputTokens: 10, outputTokens: 3 } })),
}))
vi.mock('@/lib/billing/usage', () => ({ recordAiTokens: vi.fn() }))

import { generateTextTracked } from '@/lib/ai/tracked'
import { recordAiTokens } from '@/lib/billing/usage'

describe('generateTextTracked (F-09)', () => {
  it('zapisuje zużycie z modelem i źródłem, także bez firmy', async () => {
    const r = await generateTextTracked({ source: 'i18n_translate' }, {
      model: 'anthropic/claude-haiku-5.5',
      prompt: 'a',
    } as never)
    expect(r.text).toBe('x')
    expect(recordAiTokens).toHaveBeenCalledWith({
      companyId: null,
      userId: null,
      source: 'i18n_translate',
      model: 'anthropic/claude-haiku-5.5',
      usage: { inputTokens: 10, outputTokens: 3 },
    })
  })
})
