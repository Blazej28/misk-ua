import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { previewText, tidyPushText } from '@/lib/push/send'
import { nightDigestText } from '@/lib/push/night-digest'

describe('powiadomienia push – treść dymka', () => {
  it('skraca długą wiadomość do jednej linii', () => {
    const t = previewText('Dzień dobry,\n\n' + 'a'.repeat(300), 0)
    expect(t.length).toBe(140)
    expect(t).not.toContain('\n')
    expect(t.endsWith('…')).toBe(true)
  })
  it('pusta treść z plikami opisuje załączniki', () => {
    expect(previewText('  ', 1)).toBe('📎 Załącznik')
    expect(previewText('', 3)).toBe('📎 Załączniki: 3')
  })
})

describe('powiadomienia push – treść bez „krzyku” (Chrome: możliwy spam)', () => {
  it('skraca formy prawne i zamienia WIELKIE LITERY w nazwach', () => {
    expect(tidyPushText('Nowe faktury zakupu z KSeF (6): FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe(
      'Nowe faktury zakupu z KSeF (6): Fachowcy sp. z o.o.',
    )
    expect(tidyPushText('Nowy dokument od klienta: DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI')).toBe(
      'Nowy dokument od klienta: Dopieszczanie Wnętrz Błażej Dąbrowski',
    )
    expect(tidyPushText('Bank Polski Spółka Akcyjna')).toBe('Bank Polski S.A.')
  })
  it('zostawia krótkie skróty i zwykły tekst', () => {
    expect(tidyPushText('VAT, ZUS i JPK do CEIDG')).toBe('VAT, ZUS i JPK do CEIDG')
    expect(tidyPushText('Jan Kowalski · Umowa')).toBe('Jan Kowalski · Umowa')
  })
  it('zbiorczy dymek rano odmienia liczbę', () => {
    expect(nightDigestText(1).body).toBe('Czeka 1 powiadomienie. Otwórz dzwonek w MiSK.')
    expect(nightDigestText(3).body).toContain('3 powiadomienia')
    expect(nightDigestText(12).body).toContain('12 powiadomień')
    expect(nightDigestText(22).body).toContain('22 powiadomienia')
  })
})
