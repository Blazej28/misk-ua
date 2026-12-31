import { describe, expect, it } from 'vitest'
import { helpBubbleDue, helpBubbleLoginKey, helpBubbleVariant, parseHelpBubbleAction } from '@/lib/si-msk/help-bubble'

const NOW = Date.parse('2026-12-10T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString()

describe('dymek MiSKi', () => {
  it('pierwsze logowanie: pokazuje', () => {
    expect(helpBubbleDue(null, 'sid:a', NOW)).toBe(true)
  })
  it('przy tym samym logowaniu najwyżej raz', () => {
    expect(
      helpBubbleDue(
        { shown_count: 1, last_shown_at: daysAgo(0), last_login_key: 'sid:a', answered_at: null },
        'sid:a',
        NOW,
      ),
    ).toBe(false)
  })
  it('3 pierwsze logowania bez odpowiedzi: przy każdym', () => {
    expect(
      helpBubbleDue(
        { shown_count: 2, last_shown_at: daysAgo(0), last_login_key: 'sid:a', answered_at: null },
        'sid:b',
        NOW,
      ),
    ).toBe(true)
    expect(
      helpBubbleDue(
        { shown_count: 3, last_shown_at: daysAgo(1), last_login_key: 'sid:a', answered_at: null },
        'sid:b',
        NOW,
      ),
    ).toBe(false)
  })
  it('po odpowiedzi czeka 30 dni', () => {
    const row = { shown_count: 1, last_shown_at: daysAgo(10), last_login_key: 'sid:a', answered_at: daysAgo(10) }
    expect(helpBubbleDue(row, 'sid:b', NOW)).toBe(false)
    expect(helpBubbleDue({ ...row, last_shown_at: daysAgo(30) }, 'sid:b', NOW)).toBe(true)
  })
  it('potem mniej więcej raz w miesiącu', () => {
    expect(
      helpBubbleDue(
        { shown_count: 5, last_shown_at: daysAgo(29), last_login_key: 'sid:a', answered_at: null },
        'sid:b',
        NOW,
      ),
    ).toBe(false)
    expect(
      helpBubbleDue(
        { shown_count: 5, last_shown_at: daysAgo(31), last_login_key: 'sid:a', answered_at: null },
        'sid:b',
        NOW,
      ),
    ).toBe(true)
  })
  it('klucz logowania i akcje', () => {
    expect(helpBubbleLoginKey({ sid: 'x', exp: 1 })).toBe('sid:x')
    expect(helpBubbleLoginKey({ exp: 5 })).toBe('exp:5')
    expect(parseHelpBubbleAction('chat')).toBe('chat')
    expect(parseHelpBubbleAction('x')).toBeNull()
  })
})

describe('helpBubbleVariant – co drugi dymek o przepisach', () => {
  it('ogólny, przepisy, ogólny…', () => {
    expect(helpBubbleVariant(null)).toBe('ogolny')
    expect(helpBubbleVariant({ shown_count: 0 })).toBe('ogolny')
    expect(helpBubbleVariant({ shown_count: 1 })).toBe('przepisy')
    expect(helpBubbleVariant({ shown_count: 2 })).toBe('ogolny')
    expect(helpBubbleVariant({ shown_count: 5 })).toBe('przepisy')
  })
})
