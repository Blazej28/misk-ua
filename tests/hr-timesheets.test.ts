import { describe, expect, it } from 'vitest'
import { canDo, daysOf, mergeIntoMonth, normalizeRows, rowTotal, sheetTotal } from '@/lib/hr/timesheets/core'
import type { MonthRow } from '@/lib/hr/attendance/rows'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('listy godzin brygadzistów', () => {
  it('liczy dni miesiąca i sumy', () => {
    expect(daysOf('2026-02')).toBe(28)
    expect(daysOf('2028-02')).toBe(29)
    expect(rowTotal({ hours: [8, 7.5, 0] })).toBe(15.5)
    expect(sheetTotal([{ hours: [8, 8] }, { hours: [4] }])).toBe(20)
  })

  it('przycina wiersze do długości miesiąca i zaokrągla do 0,25 h', () => {
    const [r] = normalizeRows('2026-02', [{ worker_id: A, hours: [7.3, ...Array(35).fill(1)] }])
    expect(r.hours).toHaveLength(28)
    expect(r.hours[0]).toBe(7.25)
  })

  it('kroki zależą od stanu i roli', () => {
    const leader = { leader: true, hr: false }
    const hr = { leader: false, hr: true }
    expect(canDo('save', null, leader)).toBe(true)
    expect(canDo('save', 'submitted', leader)).toBe(false)
    expect(canDo('save', 'returned', leader)).toBe(true)
    expect(canDo('accept', 'submitted', leader)).toBe(false)
    expect(canDo('accept', 'submitted', hr)).toBe(true)
    expect(canDo('return', 'accepted', hr)).toBe(false)
    expect(canDo('withdraw', 'submitted', leader)).toBe(true)
    expect(canDo('save', 'accepted', hr)).toBe(false)
  })

  it('przyjęcie przenosi godziny do List obecności dzień po dniu, inne osoby bez zmian', () => {
    const existing: MonthRow[] = [
      { worker_id: A, hours: 100, mode: 'random', absences: 'urlop 5-6', start_time: '07:00', max_daily: 10 },
      { worker_id: B, hours: 50, mode: 'full', absences: '', start_time: '08:00', max_daily: 8 },
    ]
    const out = mergeIntoMonth(existing, [{ worker_id: A, hours: [8, 0, 6.5] }])
    expect(out).toHaveLength(2)
    const a = out.find(r => r.worker_id === A)!
    expect(a.mode).toBe('exact')
    expect(a.hours).toBe(14.5)
    expect(a.days).toEqual([
      { day: 1, hours: 8 },
      { day: 3, hours: 6.5 },
    ])
    expect(a.start_time).toBe('07:00')
    expect(out.find(r => r.worker_id === B)!.hours).toBe(50)
  })

  it('osoba bez godzin na liście nie nadpisuje jej wiersza w miesiącu', () => {
    const existing: MonthRow[] = [
      { worker_id: A, hours: 100, mode: 'random', absences: '', start_time: '08:00', max_daily: 8 },
    ]
    expect(mergeIntoMonth(existing, [{ worker_id: A, hours: [0, 0] }])).toEqual(existing)
  })
})
