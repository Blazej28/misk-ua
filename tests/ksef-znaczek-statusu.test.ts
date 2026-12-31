import { describe, expect, it } from 'vitest'
import { KSEF_STATUS, ksefBadgeProps, ksefStatusOf } from '@/components/invoicing/api'

/** „nie wysłana” była zielona jak „w KSeF” (wariant secondary = kolor marki) – audyt 17.12.2026. */
describe('znaczek statusu KSeF', () => {
  it('zielony (default) tylko „w KSeF”', () => {
    for (const [k, v] of Object.entries(KSEF_STATUS)) {
      const p = ksefBadgeProps(v.tone)
      expect(p.variant === 'default', k).toBe(k === 'accepted')
    }
  })
  it('„nie wysłana” jest bursztynowa, OSS neutralny, błędy czerwone', () => {
    expect(ksefBadgeProps(ksefStatusOf({ ksef_status: 'not_sent' }).tone).className).toMatch(/amber/)
    expect(ksefBadgeProps(ksefStatusOf({ ksef_status: 'not_sent', oss_country: 'DE' }).tone)).toEqual({
      variant: 'outline',
    })
    expect(ksefBadgeProps(KSEF_STATUS.rejected.tone).variant).toBe('destructive')
    expect(ksefBadgeProps(KSEF_STATUS.error.tone).variant).toBe('destructive')
  })
})
