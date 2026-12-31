import { describe, expect, it } from 'vitest'
import { daysUntil, dueTokenReminder, tokenReminderText } from '@/lib/ksef/token-expiry-core'

describe('przypomnienia o wygasającym tokenie KSeF', () => {
  it('liczy dni do „Ważny do” w polskiej strefie', () => {
    expect(daysUntil('2027-03-03T10:00:00Z', '2027-02-17')).toBe(14)
    expect(daysUntil('2027-03-02T23:30:00Z', '2027-03-03')).toBe(0) // 00:30 w Polsce, 3.03
  })

  it('14 dni, 3 dni i po wygaśnięciu – każde raz', () => {
    const none = new Set<string>()
    expect(dueTokenReminder(20, none)).toBeNull()
    expect(dueTokenReminder(14, none)).toBe('14')
    expect(dueTokenReminder(10, new Set(['14']))).toBeNull()
    expect(dueTokenReminder(3, new Set(['14']))).toBe('3')
    expect(dueTokenReminder(2, none)).toBe('3')
    expect(dueTokenReminder(1, new Set(['3']))).toBeNull()
    expect(dueTokenReminder(-1, new Set(['14', '3']))).toBe('expired')
    expect(dueTokenReminder(-2, new Set(['expired']))).toBeNull()
    expect(dueTokenReminder(-30, none)).toBeNull()
  })

  it('tekst wskazuje „Połącz z KSeF” albo „Mój token KSeF”', () => {
    const firm = tokenReminderText('14', {
      companyName: 'ABC',
      validUntil: '2027-03-03T10:00:00Z',
      own: false,
      days: 14,
    })
    expect(firm.title).toBe('Token KSeF firmy wygasa za 14 dni – ABC')
    expect(firm.body).toContain('03.03.2027')
    expect(firm.body).toContain('„Połącz z KSeF”')
    const own = tokenReminderText('expired', {
      companyName: 'ABC',
      validUntil: '2027-03-03T10:00:00Z',
      own: true,
      days: -1,
    })
    expect(own.title).toBe('Twój token KSeF wygasł – ABC')
    expect(own.body).toContain('„Mój token KSeF”')
  })
})

describe('przypomnienie o certyfikacie KSeF', () => {
  it('certyfikat: inny tekst, bez wskazówki o certyfikacie', () => {
    const t = tokenReminderText('3', {
      companyName: 'ABC',
      validUntil: '2028-12-01T10:00:00Z',
      own: false,
      days: 3,
      cert: true,
    })
    expect(t.title).toBe('Certyfikat KSeF firmy wygasa za 3 dni – ABC')
    expect(t.body).toContain('Moduł Certyfikatów i Uprawnień')
    expect(t.body).not.toContain('Wskazówka')
  })
  it('token: wskazówka, że można wgrać certyfikat', () => {
    const t = tokenReminderText('14', { companyName: 'ABC', validUntil: '2027-11-30T22:59:59Z', own: false, days: 14 })
    expect(t.body).toContain('Wskazówka: zamiast tokena możesz wygenerować w KSeF certyfikat')
  })
})
