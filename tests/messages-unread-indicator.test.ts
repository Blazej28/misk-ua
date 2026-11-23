import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { newSince, titleWithCount } from '@/lib/messages/unread-store'

describe('powiadomienie o nowej wiadomości', () => {
  it('liczy tylko przyrost, nie pierwszy odczyt', () => {
    expect(newSince(null, { unread: 3, to_sign: 1 })).toEqual({ messages: 0, toSign: 0 })
    expect(newSince({ unread: 1, to_sign: 0 }, { unread: 3, to_sign: 0 })).toEqual({ messages: 2, toSign: 0 })
    expect(newSince({ unread: 3, to_sign: 1 }, { unread: 0, to_sign: 2 })).toEqual({ messages: 0, toSign: 1 })
  })

  it('tytuł karty z licznikiem, bez dublowania', () => {
    expect(titleWithCount('Moja Super Księgowa', 2)).toBe('(2) Moja Super Księgowa')
    expect(titleWithCount('(2) Moja Super Księgowa', 5)).toBe('(5) Moja Super Księgowa')
    expect(titleWithCount('(5) Moja Super Księgowa', 0)).toBe('Moja Super Księgowa')
    expect(titleWithCount('X', 150)).toBe('(99+) X')
    expect(titleWithCount('(99+) X', 0)).toBe('X')
  })

  it('ikona z czerwoną kropką jest w nagłówku, a komunikator odświeża się sam', () => {
    expect(readFileSync('components/app-header.tsx', 'utf8')).toContain('<MessagesIndicator />')
    const page = readFileSync('app/(dashboard)/messages/page.tsx', 'utf8')
    expect(page).toMatch(/setInterval\(tick, LIVE_REFRESH_MS\)/)
    expect(page).toContain('refreshUnreadMessages()')
  })
})
