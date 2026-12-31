import { describe, expect, it } from 'vitest'
import { cleanTranscript, isVoiceMedia } from '@/lib/whatsapp/voice'
import { parseMetaWebhook } from '@/lib/whatsapp/meta'

describe('wiadomości głosowe WhatsApp', () => {
  it('rozpoznaje nagranie', () => {
    expect(isVoiceMedia('audio/ogg; codecs=opus', 'audio')).toBe(true)
    expect(isVoiceMedia('audio/mpeg', 'document')).toBe(true)
    expect(isVoiceMedia('image/jpeg', 'image')).toBe(false)
  })
  it('czyści transkrypcję', () => {
    expect(cleanTranscript('Transkrypcja: „Ile mam zapłacić VAT za listopad?”')).toBe(
      'Ile mam zapłacić VAT za listopad?',
    )
    expect(cleanTranscript('[cisza]')).toBe('')
    expect(cleanTranscript('  Dzień dobry  ')).toBe('Dzień dobry')
  })
  it('webhook Meta oddaje głosówkę jako załącznik audio', () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '1', display_phone_number: '48111' },
                messages: [
                  {
                    id: 'wamid.1',
                    from: '48500',
                    timestamp: '1',
                    type: 'audio',
                    audio: { id: '123', mime_type: 'audio/ogg; codecs=opus', voice: true },
                  },
                ],
              },
            },
          ],
        },
      ],
    }
    const { messages } = parseMetaWebhook(payload)
    expect(messages[0].type).toBe('audio')
    expect(messages[0].media[0]).toMatchObject({ id: '123', mimeType: 'audio/ogg; codecs=opus' })
  })
})

import { voiceStats } from '@/lib/whatsapp/voice'
it('liczy głosówki i tokeny transkrypcji', () => {
  const u = { model: 'm', bytes: 1048576, input_tokens: 100, output_tokens: 20 }
  const s = voiceStats([
    { voice: true, transcribed: true, voice_usage: [u] },
    { voice: true, transcribed: false, voice_usage: [u] },
    null,
    {},
  ])
  expect(s).toEqual({
    voice_messages: 2,
    voice_failed: 1,
    voice_input_tokens: 200,
    voice_output_tokens: 40,
    voice_mb: 2,
  })
})
