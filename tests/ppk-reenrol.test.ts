import { describe, expect, it } from 'vitest'
import { ageOn, noticeText, reenrolGroup } from '@/lib/hr/ppk-reenrol'

describe('autozapis PPK 2027', () => {
  it('liczy wiek w pełnych latach', () => {
    expect(ageOn('1972-04-01', '2027-03-31')).toBe(54)
    expect(ageOn('1972-03-31', '2027-03-31')).toBe(55)
  })
  it('przydziela grupy według wieku przed 1.04.2027', () => {
    expect(reenrolGroup('1990-05-05')).toBe('auto')
    expect(reenrolGroup('1972-03-15')).toBe('on_request')
    expect(reenrolGroup('1957-03-01')).toBe('excluded')
    expect(reenrolGroup(null)).toBe('unknown')
  })
  it('pismo dla 55+ mówi o wniosku', () => {
    expect(noticeText({ company: 'X', employee: 'Jan Nowak', group: 'on_request' })).toContain(
      'wyłącznie na Pana/Pani wniosek',
    )
    expect(noticeText({ company: 'X', employee: 'Jan Nowak', group: 'auto' })).toContain('najwcześniej 1 marca 2027')
  })
})
