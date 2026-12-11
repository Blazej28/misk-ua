import { describe, expect, it } from 'vitest'
import { BARGE_FRAMES, bargeThreshold, detectSpeech } from '@/components/si-msk/miska-barge-in'

describe('MiSKa etap 3 – przerywanie głosem', () => {
  it('próg ponad echo z głośnika, nie niższy niż cichy głos', () => {
    expect(bargeThreshold(0)).toBe(0.045)
    expect(bargeThreshold(0.01)).toBe(0.045)
    expect(bargeThreshold(0.05)).toBeCloseTo(0.14)
  })

  it('mowa = kilka kolejnych głośnych pomiarów', () => {
    const t = 0.05
    expect(detectSpeech(Array(BARGE_FRAMES).fill(0.2), t)).toBe(true)
    expect(detectSpeech([...Array(BARGE_FRAMES - 1).fill(0.2), 0.01], t)).toBe(false)
    expect(detectSpeech(Array(BARGE_FRAMES - 1).fill(0.2), t)).toBe(false)
  })

  it('pojedynczy stuk nie przerywa', () => {
    expect(detectSpeech([0.01, 0.01, 0.9, 0.01, 0.01, 0.01], 0.05)).toBe(false)
  })
})
