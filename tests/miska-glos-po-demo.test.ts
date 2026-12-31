import { afterEach, describe, expect, it, vi } from 'vitest'

/** 22.12.2026: po demo (204 = bez naturalnego głosu) i zalogowaniu w tej samej karcie głos z serwera nie wracał. */
afterEach(() => vi.unstubAllGlobals())

describe('głos MiSKi po przejściu z demo na konto', () => {
  it('po odpowiedzi 204 następny odczyt znowu pyta serwer', async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }))
    class FakeAudio {
      pause() {}
      play = async () => undefined
    }
    vi.stubGlobal('window', {})
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('fetch', f)
    const { speakText } = await import('@/components/si-msk/miska-voice')
    speakText('m1', 'Dzień dobry')
    await new Promise(r => setTimeout(r, 5))
    speakText('m2', 'Dzień dobry')
    await new Promise(r => setTimeout(r, 5))
    expect(f).toHaveBeenCalledTimes(2)
  })
})
