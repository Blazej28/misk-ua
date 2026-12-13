import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CHECKLIST_DONE_STATUSES, monthFromText } from '@/lib/client/month-confirm-core'
import { MONTH_CONFIRM_WA } from '@/lib/client/month-confirm-texts'

const now = new Date('2026-12-13T12:00:00Z')

describe('комплект документів: місяць із повідомлення', () => {
  it('без назви місяця – поточний місяць', () => {
    expect(monthFromText('усе надіслано, місяць готовий', now)).toBe('2026-12')
  })
  it('назва місяця в різних відмінках', () => {
    expect(monthFromText('листопад готовий', now)).toBe('2026-11')
    expect(monthFromText('документи за жовтня', now)).toBe('2026-10')
    expect(monthFromText('у травні все', now)).toBe('2026-05')
  })
  it('минулий місяць і перехід року', () => {
    expect(monthFromText('за минулий місяць комплект', now)).toBe('2026-11')
    expect(monthFromText('грудень готовий', new Date('2027-01-05T12:00:00Z'))).toBe('2026-12')
  })
})

describe('комплект документів: WhatsApp', () => {
  it('статуси такі самі, як у Панелі клієнта', () => {
    expect([...CHECKLIST_DONE_STATUSES].sort()).toEqual(['added', 'approved', 'not_applicable'])
  })
  it('MiSKA не обіцяє запису без запису', () => {
    const src = readFileSync('lib/whatsapp/incoming.ts', 'utf8')
    expect(src).not.toMatch(/Oznaczam miesi/)
    expect(src).toContain('confirmMonthComplete(company.id, month, user.id)')
  })
  it('список браків скорочено, українською', () => {
    const t = MONTH_CONFIRM_WA.missing('Компанія', '2026-11', ['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect(t).toContain('a, b, c, d, e і ще 2')
    expect(t).toContain('листопад 2026')
  })
})
