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
        { role: 'assistant', content: 'Cześć, tu MiSKa' },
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

describe('akcje systemu w historii', () => {
  it('oznacza wynik akcji jako wykonany przez system', () => {
    const h = whatsappHistory([
      {
        direction: 'outgoing',
        body: '✅ Wysłałem plik do Andrii Kowalczuk.',
        raw_payload: { source: 'action', action: 'forward_file' },
      },
      { direction: 'incoming', body: 'wyślij do Andrii', media_content_type: 'application/pdf', num_media: 1 },
    ])
    expect(h[1].content).toMatch(/^\[Akcja systemu MiSKa \(przekazanie pliku\) – to zostało naprawdę wykonane/)
    expect(h[1].content).toContain('Wysłałem plik do Andrii')
  })
  it('starsze komunikaty akcji rozpoznaje po początku, zwykłe odpowiedzi zostawia', () => {
    const h = whatsappHistory([
      { direction: 'outgoing', body: 'Masz 3 firmy.' },
      { direction: 'outgoing', body: '📁 Zapisałem plik w Kadrach.' },
      { direction: 'incoming', body: 'pytanie' },
    ])
    expect(h[1].content).toMatch(/^\[Akcja systemu MiSKa \(akcja\)/)
    expect(h[2].content).toBe('Masz 3 firmy.')
  })
})
