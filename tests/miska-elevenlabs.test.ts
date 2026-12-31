import { afterEach, describe, expect, it, vi } from 'vitest'
import { deleteElevenLabsHistory, elevenLabsConfig, elevenLabsSpeech } from '@/lib/si-msk/elevenlabs'

const cfg = { key: 'k', voiceId: 'glos1', model: 'eleven_v4_turbo' }
afterEach(() => vi.unstubAllGlobals())

describe('głos MiSKi z ElevenLabs', () => {
  it('włącza się dopiero, gdy są klucz i numer głosu', () => {
    expect(elevenLabsConfig({ ELEVENLABS_API_KEY: 'k' })).toBeNull()
    expect(elevenLabsConfig({ ELEVENLABS_VOICE_ID: 'v' })).toBeNull()
    expect(elevenLabsConfig({ ELEVENLABS_API_KEY: ' k ', ELEVENLABS_VOICE_ID: 'glos1' })).toEqual(cfg)
  })

  it('wysyła tekst po ukraińsku bez numeru PESEL, a numer NIP zostawia', async () => {
    const f = vi.fn(
      async (_url: string, _init: RequestInit) => new Response('mp3', { headers: { 'request-id': 'r1' } }),
    )
    vi.stubGlobal('fetch', f)
    const s = await elevenLabsSpeech(cfg, 'PESEL 44051401359, NIP 5260250274')
    expect(s?.audio.byteLength).toBe(3)
    expect(f.mock.calls[0][0]).toContain('/text-to-speech/glos1?')
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({
      text: 'PESEL [PESEL na ekranie], NIP 5260250274',
      model_id: 'eleven_v4_turbo',
      language_code: 'uk',
    })
  })

  it('błąd dostawcy = null (trasa przechodzi na głos zapasowy)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubGlobal('fetch', async () => new Response('brak środków', { status: 401 }))
    expect(await elevenLabsSpeech(cfg, 'Dzień dobry')).toBeNull()
  })

  it('usuwa z historii właśnie ten odczyt, także gdy odpowiedź nie podała numeru wpisu', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      return Response.json({
        history: [
          { history_item_id: 'inny', request_id: 'r0', text: 'Dzień dobry' },
          { history_item_id: 'ten', request_id: 'r1', text: 'Dzień dobry' },
        ],
      })
    })
    expect(await deleteElevenLabsHistory(cfg, { text: 'Dzień dobry', requestId: 'r1', historyId: null }, [0])).toBe(
      true,
    )
    expect(calls.at(-1)).toBe('DELETE https://api.elevenlabs.io/v1/history/ten')
  })

  it('wpis pojawia się w historii z opóźnieniem (404) – próbuje ponownie, aż go usunie', async () => {
    let tries = 0
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'DELETE') return Response.json({ history: [] })
      return new Response(null, { status: ++tries < 3 ? 404 : 200 })
    })
    const entry = { text: 'Dzień dobry', requestId: 'r1', historyId: 'h1' }
    expect(await deleteElevenLabsHistory(cfg, entry, [0, 0, 0])).toBe(true)
    expect(tries).toBe(3)
  })
})
