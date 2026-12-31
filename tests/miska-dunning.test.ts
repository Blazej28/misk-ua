import { describe, expect, it } from 'vitest'
import { cleanPlan } from '@/lib/si-msk/dunning'

describe('MiSKa – windykacja', () => {
  it('plan: porządkuje dni i ogranicza zakresy', () => {
    expect(cleanPlan({ enabled: true, before: 99, after: [14, 1, 7, 7, 0, 400] })).toEqual({
      enabled: true,
      before: 60,
      after: [1, 7, 14],
    })
    expect(cleanPlan({ enabled: false })).toEqual({ enabled: false, before: 3, after: [1, 7, 14] })
  })
})
