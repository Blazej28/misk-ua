import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

/** Audyt 360, SEC-08: nagrania z obcych numerów mają limit sprawdzany przed pobraniem pliku i modelem. */
let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
const h = vi.hoisted(() => ({
  download: vi.fn(async (_id: string, _max: number) => ({ buffer: new ArrayBuffer(8), contentType: 'audio/ogg' })),
  transcribe: vi.fn(async () => ({ text: null, usage: {} })),
  save: vi.fn(async () => null),
  send: vi.fn(async (_m: { body: string }) => ({ ok: true })),
}))
vi.mock('@/lib/client-comm/inbound', () => ({ routeMetaToCompany: async () => false, applyProviderStatus: vi.fn() }))
vi.mock('@/lib/whatsapp/meta', async o => ({
  ...(await o<object>()),
  metaDownloadMedia: h.download,
  metaMarkRead: async () => true,
}))
vi.mock('@/lib/whatsapp/voice', async o => ({ ...(await o<object>()), transcribeVoice: h.transcribe }))
vi.mock('@/lib/voice/store', async o => ({ ...(await o<object>()), saveVoiceRecording: h.save }))
vi.mock('@/lib/whatsapp/send', async o => ({
  ...(await o<object>()),
  sendWhatsAppText: h.send,
  flushQueuedWhatsApp: async () => ({ sent: 0, companyId: null, companyName: null }),
}))

import { processMessage } from '@/lib/whatsapp/meta-process'
import { VOICE_LIMIT_TEXT, VOICE_LIMITS } from '@/lib/whatsapp/voice-limit'

let n = 0
const voice = (from: string) =>
  processMessage({
    id: `wamid.${++n}`,
    from,
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: 'audio',
    text: '',
    media: [{ id: `m${n}`, mimeType: 'audio/ogg', fileName: null }],
    contactName: null,
    phoneNumberId: '1',
    displayNumber: '48111',
  } as never)

beforeEach(() => {
  db = new ChaosDb()
  db.clock = Date.now()
  vi.clearAllMocks()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})

describe('limit nagrań z WhatsAppa', () => {
  it('kolejne nagranie obcego numeru ponad limit: bez pobrania, modelu i zapisu pliku, jedna odpowiedź', async () => {
    for (let i = 0; i < VOICE_LIMITS.guestPerDay; i++) await voice('48500100200')
    expect(h.transcribe).toHaveBeenCalledTimes(VOICE_LIMITS.guestPerDay)
    expect(h.download.mock.calls[0][1]).toBe(VOICE_LIMITS.guestMaxBytes)
    vi.clearAllMocks()
    await voice('48500100200')
    await voice('48500100200')
    expect(h.download).not.toHaveBeenCalled()
    expect(h.transcribe).not.toHaveBeenCalled()
    expect(h.save).not.toHaveBeenCalled()
    expect(h.send.mock.calls.map(c => c[0].body)).toEqual([VOICE_LIMIT_TEXT])
  })

  it('wiele obcych numerów razem nie przekroczy wspólnej puli', async () => {
    const numbers = Math.ceil(VOICE_LIMITS.guestsPerDay / VOICE_LIMITS.guestPerDay) + 3
    for (let i = 0; i < numbers; i++)
      for (let j = 0; j < VOICE_LIMITS.guestPerDay; j++) await voice(`485001${String(i).padStart(5, '0')}`)
    expect(h.transcribe).toHaveBeenCalledTimes(VOICE_LIMITS.guestsPerDay)
  })

  it('osoba z kontem nagrywa dalej mimo limitu gości', async () => {
    db.rows('users').push({
      id: 'U1',
      name: 'Jan',
      email: 'jan@x.test',
      phone: '+48600700800',
      role: 'user',
      is_demo: false,
    })
    for (let i = 0; i < VOICE_LIMITS.guestPerDay + 3; i++) await voice('48600700800')
    expect(h.transcribe).toHaveBeenCalledTimes(VOICE_LIMITS.guestPerDay + 3)
  })
})
