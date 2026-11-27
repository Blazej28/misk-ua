import { describe, expect, it } from 'vitest'
import { conversationMessages, whatsappHistory } from '@/lib/si-msk/conversation'

describe('whatsappHistory', () => {
  it('opisuje zdjęcie z podpisem i układa od najstarszej', () => {
    const rows = [
      { direction: 'outgoing', body: '❓ Nie znalazłem w tym pliku prac ani kwot.' },
      { direction: 'outgoing', body: '📄 Mam protokół dla firmy X.' },
      { direction: 'incoming', body: 'Protokół', media_content_type: 'image/jpeg', num_media: 1 },
    ]
    const h = whatsappHistory(rows)
    expect(h[0]).toEqual({ role: 'user', content: expect.stringContaining('zdjęcie z podpisem „Protokół”') })
    expect(h.map(t => t.role)).toEqual(['user', 'assistant', 'assistant'])
  })

  it('pomija komunikat „Sprawdzam dane…”', () => {
    const h = whatsappHistory([
      { direction: 'outgoing', body: 'Sprawdzam dane firmy X, odpowiem za chwile.' },
      { direction: 'incoming', body: 'Ile mam przychodu?' },
    ])
    expect(h).toEqual([{ role: 'user', content: 'Ile mam przychodu?' }])
  })
})

describe('conversationMessages', () => {
  it('zaczyna od użytkownika i łączy sąsiednie wiadomości tej samej roli', () => {
    const m = conversationMessages(
      [
        { role: 'assistant', content: 'Cześć, tu MiSKA' },
        { role: 'user', content: 'Protokół [zdjęcie]' },
        { role: 'assistant', content: 'Mam protokół' },
        { role: 'assistant', content: 'Nie znalazłem prac' },
      ],
      'Czy protokół został zapisany?',
    )
    expect(m.map(t => t.role)).toEqual(['user', 'assistant', 'user'])
    expect(m[1].content).toBe('Mam protokół\nNie znalazłem prac')
    expect(m[2].content).toBe('Czy protokół został zapisany?')
  })

  it('bez historii to samo pytanie', () => {
    expect(conversationMessages([], 'Ile VAT?')).toEqual([{ role: 'user', content: 'Ile VAT?' }])
  })
})
