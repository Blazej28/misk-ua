import { describe, expect, it } from 'vitest'
import { cleanHistory, HISTORY_MAX_MESSAGES, HISTORY_TTL_MS } from '@/lib/si-msk/chat-history-core'
import { recentForModel } from '@/components/si-msk/use-miska-history'

const now = Date.parse('2026-12-02T16:00:00Z')
const ago = (ms: number) => new Date(now - ms).toISOString()

describe('historia rozmowy z MiSKą (24 h)', () => {
  it('pomija wiadomości starsze niż 24 h, błędy i śmieci', () => {
    const out = cleanHistory(
      [
        { role: 'user', content: 'stare', at: ago(HISTORY_TTL_MS + 1000) },
        { role: 'user', content: 'Ile mam faktur?', at: ago(15 * 60_000) },
        { role: 'assistant', content: 'Masz 3.', at: ago(14 * 60_000), answerId: 'abc-1' },
        { role: 'assistant', content: 'błąd', error: true },
        { role: 'system', content: 'x' },
        { role: 'user', content: '   ' },
        null,
      ],
      now,
    )
    expect(out.map(m => m.content)).toEqual(['Ile mam faktur?', 'Masz 3.'])
    expect(out[1].answerId).toBe('abc-1')
  })

  it('brak czasu albo czas z przyszłości = teraz; złe id odrzuca', () => {
    const out = cleanHistory(
      [
        { role: 'user', content: 'a', at: ago(-60_000), offerId: 'x; drop' },
        { role: 'user', content: 'b' },
      ],
      now,
    )
    expect(out.every(m => m.at === new Date(now).toISOString())).toBe(true)
    expect(out[0].offerId).toBeUndefined()
  })

  it('trzyma najwyżej limit najnowszych wiadomości', () => {
    const raw = Array.from({ length: HISTORY_MAX_MESSAGES + 5 }, (_, i) => ({
      role: 'user',
      content: `q${i}`,
      at: ago(1000),
    }))
    const out = cleanHistory(raw, now)
    expect(out).toHaveLength(HISTORY_MAX_MESSAGES)
    expect(out[out.length - 1].content).toBe(`q${HISTORY_MAX_MESSAGES + 4}`)
  })

  it('do modelu idą tylko wiadomości z 24 h bez błędów', () => {
    const msgs = [
      { role: 'user' as const, content: 'stare', at: ago(HISTORY_TTL_MS + 1) },
      { role: 'user' as const, content: 'nowe', at: ago(1000) },
      { role: 'assistant' as const, content: 'błąd', error: true },
      { role: 'user' as const, content: 'bez czasu' },
    ]
    expect(recentForModel(msgs, now).map(m => m.content)).toEqual(['nowe', 'bez czasu'])
  })
})
