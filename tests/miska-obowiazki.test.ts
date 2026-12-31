import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/business-duties/server', () => ({
  DUTIES_PATH: '/client/bhp-i-obowiazki',
  loadDuties: vi.fn(async () => ({
    profile: { industry: 'budownictwo', staff: 1, traits: ['rusztowania'] },
    saved: true,
    marks: {
      'ocena-ryzyka': { status: 'have', valid_until: null },
      'badania-lekarskie': { status: 'have', valid_until: '2026-12-01' },
    },
  })),
}))
import { dutiesAnswer } from '@/lib/si-msk/duties-tool'

describe('MiSKa: „co z moim BHP?”', () => {
  it('podaje, czego brakuje, co firma ma i co straciło ważność', async () => {
    const text = await dutiesAnswer('f', 'bhp', '2026-12-30')
    const [todo, have] = text.split('Firma już ma')
    expect(todo).toContain('Do przygotowania')
    expect(todo).toMatch(/Badania lekarskie pracowników.*ważność minęła 2026-12-01/)
    expect(have).toContain('Ocena ryzyka zawodowego')
    expect(text).toContain('/client/bhp-i-obowiazki')
  })
})
