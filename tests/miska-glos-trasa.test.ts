import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ demo: false, full: '', speech: vi.fn() }))
vi.mock('next/server', async orig => ({ ...(await orig<object>()), after: () => undefined }))
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => ({ id: 'u1', role: 'company_owner' }),
  getSession: async () => ({ uid: 'u1', demo: h.demo }),
}))
vi.mock('@/lib/security/ip-rate-limit', () => ({ keyRateLimited: async (bucket: string) => bucket === h.full }))
vi.mock('@/lib/si-msk/elevenlabs', () => ({
  elevenLabsConfig: () => ({ key: 'k', voiceId: 'v', model: 'm' }),
  elevenLabsSpeech: h.speech,
  deleteElevenLabsHistory: async () => true,
}))

import { POST } from '@/app/api/si-msk/glos/route'

const ask = () =>
  POST(
    new Request('http://x/api/si-msk/glos', { method: 'POST', body: JSON.stringify({ text: 'Dzień dobry' }) }) as never,
  )

beforeEach(() => {
  h.demo = false
  h.full = ''
  vi.stubEnv('OPENAI_API_KEY', '')
  h.speech.mockReset().mockResolvedValue({ audio: new ArrayBuffer(3), text: '', requestId: null, historyId: null })
})

describe('/api/si-msk/glos', () => {
  it('zwykły użytkownik słyszy ElevenLabs', async () => {
    h.demo = false
    const r = await ask()
    expect(r.status).toBe(200)
    expect(r.headers.get('Content-Type')).toBe('audio/mpeg')
  })

  it('demo też słyszy ElevenLabs', async () => {
    h.demo = true
    expect((await ask()).status).toBe(200)
  })

  it.each(['miska-tts-demo', 'miska-tts-demo-all'])('demo po limicie %s: głos przeglądarki', async bucket => {
    h.demo = true
    h.full = bucket
    expect((await ask()).status).toBe(204)
    expect(h.speech).not.toHaveBeenCalled()
  })
})
