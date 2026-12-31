import { describe, expect, it } from 'vitest'
import { isPublicApi } from '@/lib/auth/api-access'
import { placeGuide, type Rect } from '@/lib/tour/guide-place'
import { CLIP_ID_RE, clipId, clipUrl, MOUTH_FPS, mouthTrack, narrationText, stepNarration } from '@/lib/tour/narration'
import { NARRATION_CLIPS, narrationClip } from '@/lib/tour/narration-clips'
import { stepsForLayout, TOURS } from '@/lib/tour/tours'

describe('teksty nagrań MiSKi', () => {
  it('zamienia zapis z ekranu na tekst do czytania', () => {
    expect(narrationText('Pieniądze → „Podatki i ZUS”: np. PIT-37 z KSeF – od 1.02.2026.')).toBe(
      'Pieniądze, Podatki i ZUS: na przykład PIT 37 z Ksef, od 1 lutego 2026.',
    )
    expect(stepNarration({ title: 'KSeF – po co to?', body: 'Tak.' })).toBe('Ksef, po co to? Tak.')
    expect(stepNarration({ title: 'Nabywca', body: 'Wpisz NIP.' })).toBe('Nabywca. Wpisz NIP.')
  })

  it('każdy krok samouczka ma tekst do nagrania, a w nim nie ma znaków, których lektor nie przeczyta', () => {
    for (const v2 of [false, true])
      for (const t of TOURS)
        for (const s of stepsForLayout(t, v2)) expect(narrationClip(clipId(stepNarration(s)))).not.toBeNull()
    for (const c of NARRATION_CLIPS) {
      expect(c.id).toMatch(CLIP_ID_RE)
      expect(c.text, c.where).not.toMatch(/[„”"→…<>*_[\]⋯]/)
      expect(c.text.length, c.where).toBeLessThan(1500)
    }
  })

  it('różne teksty mają różne numery, a adres nagrania jest publiczny', () => {
    expect(new Set(NARRATION_CLIPS.map(c => c.id)).size).toBe(new Set(NARRATION_CLIPS.map(c => c.text)).size)
    expect(isPublicApi('GET', clipUrl('Dzień dobry'))).toBe(true)
    expect(isPublicApi('POST', clipUrl('Dzień dobry'))).toBe(false)
    expect(isPublicApi('GET', '/api/public/glos-samouczka/../x')).toBe(false)
  })
})

describe('ruch ust', () => {
  it('cisza zamyka usta, głośny dźwięk je otwiera', () => {
    const rate = 8000
    const pcm = new Float32Array(rate * 2)
    for (let i = rate; i < pcm.length; i++) pcm[i] = Math.sin(i * 0.3) * 0.5
    const track = mouthTrack(pcm, rate)
    expect(track.length).toBe(2 * MOUTH_FPS)
    expect(track[20]).toBe(-1)
    expect(track[90]).toBeGreaterThan(0.6)
    expect(Math.max(...mouthTrack(new Float32Array(800), rate))).toBe(-1)
  })
})

describe('miejsce MiSKi', () => {
  const vp = { w: 1280, h: 800 }
  const hits = (a: Rect, b: Rect) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

  it('stoi obok karty, nie zasłania ani jej, ani podświetlenia, i wskazuje w jego stronę', () => {
    const hole = { top: 100, left: 20, width: 220, height: 40 }
    const card = { top: 92, left: 254, width: 380, height: 240 }
    const p = placeGuide({ card, hole, vp, small: false })
    expect(p.kind).toBe('postac')
    expect(hits(p, hole)).toBe(false)
    expect(hits(p, card)).toBe(false)
    expect(p.flip).toBe(true)
  })

  it('nie wychodzi poza ekran, nawet gdy podświetlenie zajmuje go prawie cały', () => {
    const p = placeGuide({
      card: { top: 12, left: 12, width: 366, height: 290 },
      hole: { top: 145, left: 4, width: 382, height: 690 },
      vp: { w: 390, h: 844 },
      small: true,
    })
    expect(p.top).toBeGreaterThan(0)
  })

  it('na telefonie jest kółkiem w granicach ekranu', () => {
    const phone = { w: 390, h: 844 }
    for (const top of [12, 580]) {
      const card = { top, left: 12, width: 366, height: 250 }
      const p = placeGuide({ card, hole: null, vp: phone, small: true })
      expect(p.kind).toBe('kolko')
      expect(p.top).toBeGreaterThanOrEqual(8)
      expect(p.top + p.height).toBeLessThanOrEqual(phone.h)
    }
  })
})
