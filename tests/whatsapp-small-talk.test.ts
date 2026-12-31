import { describe, expect, it } from 'vitest'
import { smallTalkReply } from '@/lib/whatsapp/small-talk'

describe('WhatsApp: podziękowania bez modelu (F-04)', () => {
  it('rozpoznaje podziękowania, potwierdzenia i same emoji', () => {
    expect(smallTalkReply('Dziękuję!')).toMatch(/Будь ласка/)
    expect(smallTalkReply('dzięki wielkie')).toMatch(/Будь ласка/)
    expect(smallTalkReply('OK')).toBe('👍')
    expect(smallTalkReply('👍')).toBe('🙂')
  })
  it('pytania i polecenia idą do MiSKi', () => {
    expect(smallTalkReply('ok, a ile mam zapłacić VAT?')).toBeNull()
    expect(smallTalkReply('TAK')).toBeNull()
    expect(smallTalkReply('nie')).toBeNull()
    expect(smallTalkReply('pomoc')).toBeNull()
    expect(smallTalkReply('')).toBeNull()
  })
  it('„ok” po pytaniu MiSKi idzie do MiSKi', () => {
    const history = [{ role: 'assistant' as const, content: 'Czy mam przygotować szkic faktury?' }]
    expect(smallTalkReply('ok', history)).toBeNull()
    expect(smallTalkReply('dzięki', [{ role: 'assistant' as const, content: 'Gotowe.' }])).toMatch(/Будь ласка/)
  })
})
