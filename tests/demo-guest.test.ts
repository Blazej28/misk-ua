import { describe, expect, it } from 'vitest'
import { guestDemoEmail, isGuestDemoEmail, parseGuestContact } from '@/lib/demo/guest'
import { normalizePhone } from '@/lib/phone'

describe('demo bez rejestracji', () => {
  it('adres gościa jest techniczny i rozpoznawalny', () => {
    const e = guestDemoEmail()
    expect(e).toMatch(/^gosc-[0-9a-f]{20}@demo\.misk\.work$/)
    expect(isGuestDemoEmail(e)).toBe(true)
    expect(isGuestDemoEmail('jan@firma.pl')).toBe(false)
    expect(guestDemoEmail()).not.toBe(e)
  })

  it('kontakt jest dobrowolny: pusty, e-mail albo telefon', () => {
    expect(parseGuestContact('', normalizePhone)).toEqual({ email: null, phone: null })
    expect(parseGuestContact('  Jan@Firma.PL ', normalizePhone)).toEqual({ email: 'jan@firma.pl', phone: null })
    expect(parseGuestContact('600 100 200', normalizePhone)?.phone).toBeTruthy()
    expect(parseGuestContact('jan@', normalizePhone)).toBeNull()
    expect(parseGuestContact('abc', normalizePhone)).toBeNull()
  })
})
