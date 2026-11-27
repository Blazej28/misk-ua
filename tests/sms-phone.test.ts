import { describe, expect, it } from 'vitest'
import { normalizePhone } from '@/lib/sms/phone'

describe('normalizePhone', () => {
  it('dodaje +48 i czyści spacje', () => {
    expect(normalizePhone('600 100 200')).toBe('+48600100200')
    expect(normalizePhone('0048600100200')).toBe('+48600100200')
    expect(normalizePhone('+44 7700 900123')).toBe('+447700900123')
    expect(normalizePhone('abc')).toBeNull()
  })
})
