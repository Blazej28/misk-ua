import { describe, expect, it } from 'vitest'
import {
  extractReferralCode,
  formatPhone,
  GUEST_T,
  guestRegisterLink,
  hasRealQuestion,
  miskWaDigits,
  openGuestToken,
  sealGuestToken,
  waReferralHref,
  waReferralText,
  waShareHref,
  waShortLink,
} from '@/lib/whatsapp/guest-core'
import { buildVisitorPrompt } from '@/lib/visitor-chat/core'

const SECRET = 'test-secret-1234567890'

describe('WhatsApp MiSKi dla numeru spoza MiSK', () => {
  it('link wa.me z kodem polecenia i odczyt kodu z gotowej wiadomości', () => {
    const href = waReferralHref('48455449445', 'ABCD2345')
    expect(href.startsWith('https://wa.me/48455449445?text=')).toBe(true)
    const text = decodeURIComponent(href.split('text=')[1])
    expect(text).toBe(waReferralText('ABCD2345'))
    expect(extractReferralCode(text)).toBe('ABCD2345')
    expect(waShareHref(href).startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(waShareHref(href).split('text=')[1])).toContain(href)
    expect(decodeURIComponent(waShareHref(href, '48455449445').split('text=')[1])).toContain('+48 455 449 445')
  })

  it('krótki link /wa/KOD i krótka wiadomość z kodem', () => {
    expect(waShortLink('https://www.misk.work/', '2T2JD8VT')).toBe('https://www.misk.work/wa/2T2JD8VT')
    expect(waReferralText('2T2JD8VT')).toBe('Добрий день, MiSKa! 👋 #2T2JD8VT')
    expect(extractReferralCode('Dzień dobry MiSKa! 👋 #23456789')).toBe('23456789')
    expect(extractReferralCode('Dzień dobry MiSKa! Chcę poznać MiSK. Kod polecenia: 2T2JD8VT')).toBe('2T2JD8VT')
    expect(extractReferralCode('link www.misk.work/wa/2T2JD8VT')).toBe('2T2JD8VT')
  })

  it('kod z różnych zapisów, ale nie „KOD 123456” (potwierdzenie numeru)', () => {
    expect(extractReferralCode('polecenie: abcd2345')).toBe('ABCD2345')
    expect(extractReferralCode('mam link https://www.misk.work/p/XYZW2345 od kolegi')).toBe('XYZW2345')
    expect(extractReferralCode('KOD 123456')).toBeNull()
    expect(extractReferralCode('Dzień dobry, ile kosztuje program?')).toBeNull()
  })

  it('numer MiSKi z konfiguracji', () => {
    expect(miskWaDigits('+48 455 449 445')).toBe('48455449445')
    expect(miskWaDigits('')).toBeNull()
  })

  it('samo powitanie z linku nie jest pytaniem; prawdziwe pytanie tak', () => {
    expect(hasRealQuestion(waReferralText('ABCD2345'))).toBe(false)
    expect(hasRealQuestion('Dzień dobry')).toBe(false)
    expect(hasRealQuestion('cześć MiSKa!')).toBe(false)
    expect(hasRealQuestion('Dzień dobry, czy wystawię fakturę do KSeF?')).toBe(true)
    expect(hasRealQuestion(`${waReferralText('ABCD2345')} Ile to kosztuje?`)).toBe(true)
  })

  it('token numeru: szyfrowany, z kodem, wygasa, nie da się podrobić', () => {
    const exp = Date.now() + 60_000
    const t = sealGuestToken({ phone: '+48600123456', code: 'ABCD2345', exp }, SECRET)
    expect(t).not.toContain('600123456')
    expect(openGuestToken(t, SECRET)).toEqual({ phone: '+48600123456', code: 'ABCD2345', exp })
    expect(openGuestToken(t, 'inny-sekret-1234567890')).toBeNull()
    expect(openGuestToken(t, SECRET, exp + 1)).toBeNull()
    const tampered = t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA')
    expect(openGuestToken(tampered, SECRET)).toBeNull()
    expect(openGuestToken('x', SECRET)).toBeNull()
    expect(openGuestToken(null, SECRET)).toBeNull()
  })

  it('link rejestracji: z poleceniem przez /p/KOD, bez – /register', () => {
    expect(guestRegisterLink('https://www.misk.work/', 'ABCD2345', 'tok')).toBe(
      'https://www.misk.work/p/ABCD2345?wa=tok',
    )
    expect(guestRegisterLink('https://www.misk.work', null, 'tok')).toBe('https://www.misk.work/register?wa=tok')
  })

  it('powitanie przedstawia MiSKę i podaje link', () => {
    const w = GUEST_T.welcome('https://x/p/A', true)
    expect(w).toContain('Я MiSKa')
    expect(w).toContain('Чим можу допомогти?')
    expect(w).toContain('https://x/p/A')
    expect(formatPhone('+48600123456')).toBe('+48 600 123 456')
  })

  it('prompt czatu dla WhatsAppa: link rejestracji i bez przycisku „Zostaw kontakt”', () => {
    const p = buildVisitorPrompt('17 grudnia 2026', false, { registerLink: 'https://x/p/ABCD2345?wa=t' })
    expect(p).toContain('https://x/p/ABCD2345?wa=t')
    expect(p).toContain('KANAŁ: rozmawiasz na WhatsAppie')
    expect(buildVisitorPrompt('17 grudnia 2026', false)).not.toContain('KANAŁ')
  })
})
