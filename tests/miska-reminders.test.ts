import { describe, expect, it } from 'vitest'
import { cleanReminderText, formatLocal, localToUtc, reminderTimeOk } from '@/lib/si-msk/reminders-core'
import { REMINDER_LOCALE, REMINDER_TZ, SOURCES_RULE } from '@/lib/si-msk/assistant-actions-texts'

describe('MiSKa etap 4 – przypomnienia', () => {
  it('czas lokalny Warszawy zimą i latem → UTC', () => {
    expect(localToUtc('2026-12-18', '08:00', 'Europe/Warsaw')?.toISOString()).toBe('2026-12-18T07:00:00.000Z')
    expect(localToUtc('2026-07-18', '08:00', 'Europe/Warsaw')?.toISOString()).toBe('2026-07-18T06:00:00.000Z')
    expect(localToUtc('2026-12-18', null, 'Europe/Kyiv')?.toISOString()).toBe('2026-12-18T06:00:00.000Z')
  })

  it('zmiana czasu (ostatnia niedziela marca)', () => {
    expect(localToUtc('2027-03-28', '12:00', 'Europe/Warsaw')?.toISOString()).toBe('2027-03-28T10:00:00.000Z')
  })

  it('złe daty i godziny', () => {
    expect(localToUtc('18.12.2026', '08:00', 'Europe/Warsaw')).toBeNull()
    expect(localToUtc('2026-13-01', '08:00', 'Europe/Warsaw')).toBeNull()
    expect(localToUtc('2026-12-18', '25:00', 'Europe/Warsaw')).toBeNull()
  })

  it('tylko przyszłość, najwyżej rok', () => {
    const now = new Date('2026-12-11T19:00:00Z')
    expect(reminderTimeOk(new Date('2026-12-18T07:00:00Z'), now)).toBe(true)
    expect(reminderTimeOk(new Date('2026-12-11T18:00:00Z'), now)).toBe(false)
    expect(reminderTimeOk(new Date('2028-01-01T07:00:00Z'), now)).toBe(false)
  })

  it('tekst przypomnienia', () => {
    expect(cleanReminderText('  zapłacić\nZUS  ')).toBe('zapłacić ZUS')
    expect(cleanReminderText('x')).toBeNull()
    expect(cleanReminderText(5)).toBeNull()
  })

  it('data w formacie kraju', () => {
    expect(formatLocal('2026-12-18T07:00:00Z', REMINDER_TZ, REMINDER_LOCALE)).toMatch(/18/)
  })

  it('źródła tylko oficjalne (https)', () => {
    const links = SOURCES_RULE.match(/https:\/\/[^\s),]+/g) ?? []
    expect(links.length).toBeGreaterThan(2)
  })
})
