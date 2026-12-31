import { describe, expect, it } from 'vitest'
import { costUsd, usageColumns } from '@/lib/si-msk/pricing'

describe('koszt MiSKi z cache (F-03)', () => {
  it('bez cache – całe wejście po pełnej cenie', () => {
    expect(costUsd('anthropic/claude-sonnet-5.5', 1_000_000, 0)).toBeCloseTo(2)
  })
  it('odczyt z cache po cenie cache, zapis 1,25×', () => {
    // 1 mln wejścia: 800 tys. z cache (0,1 USD/mln), 100 tys. zapis (2,5 USD/mln), 100 tys. zwykłe (2 USD/mln)
    const usd = costUsd('anthropic/claude-sonnet-5.5', 1_000_000, 0, { read: 800_000, write: 100_000 })
    expect(usd).toBeCloseTo(0.08 + 0.25 + 0.2)
  })
  it('model bez ceny cache – 10% ceny wejścia', () => {
    expect(costUsd('claude-haiku-5.5', 1_000_000, 0, { read: 1_000_000 })).toBeCloseTo(0.01)
  })
  it('kolumny z wyniku AI SDK', () => {
    expect(
      usageColumns({
        inputTokens: 10,
        outputTokens: 2,
        inputTokenDetails: { cacheReadTokens: 7, cacheWriteTokens: 1 },
      }),
    ).toEqual({ input_tokens: 10, output_tokens: 2, cache_read_tokens: 7, cache_write_tokens: 1 })
    expect(usageColumns(undefined).cache_read_tokens).toBeNull()
  })
})
