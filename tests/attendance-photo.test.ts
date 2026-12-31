import { describe, it, expect } from 'vitest'
import { buildSchedule } from '@/lib/hr/attendance/schedule'
import { toRows } from '@/lib/hr/attendance/photo'
import { dailyLimit } from '@/lib/hr/attendance/compute'

const W = [
  { id: '11111111-1111-4111-8111-111111111111', first_name: 'Jan', last_name: 'Kowalski' },
  { id: '22222222-2222-4222-8222-222222222222', first_name: 'Olena', last_name: 'Herus' },
]

describe('lista obecności ze zdjęcia', () => {
  it('układ dzień po dniu: godziny dokładnie w dniach z listy, sobota też, reszta wolna', () => {
    // 11.2026: 2.11 pon, 7.11 sobota, 11.11 święto
    const s = buildSchedule({
      period: '2026-11',
      hours: 0,
      mode: 'exact',
      exactDays: [
        { day: 2, hours: 8, from: '07:00', to: '15:00' },
        { day: 3, hours: 6.5 },
        { day: 7, hours: 4 },
      ],
    })
    expect(s.total).toBe(18.5)
    const d2 = s.days[1]
    expect([d2.kind, d2.from, d2.to, d2.hours]).toEqual(['work', '07:00', '15:00', 8])
    expect(s.days[2].to).toBe('14:30')
    expect(s.days[6].kind).toBe('work')
    expect(s.days[3].kind).toBe('off_schedule')
    expect(s.days[10].kind).toBe('holiday')
  })

  it('dni poza okresem umowy nie liczą się do rachunku', () => {
    const s = buildSchedule({
      period: '2026-11',
      hours: 0,
      mode: 'exact',
      contractStart: '2026-11-03',
      exactDays: [
        { day: 2, hours: 8 },
        { day: 3, hours: 8 },
      ],
    })
    expect(s.total).toBe(8)
    expect(s.missing).toBe(8)
  })

  it('odpowiedź AI → wiersze: dopasowanie po id i nazwisku, godziny z od–do, nieznane osoby', () => {
    const out = toRows(
      {
        period: '2026-11',
        people: [
          {
            id: W[0].id,
            name: 'Kowalski Jan',
            days: [
              { day: 2, hours: 8, from: null, to: null },
              { day: 40, hours: 8, from: null, to: null },
            ],
            total_hours: 8,
          },
          {
            id: null,
            name: 'Herusowa Olena',
            days: [{ day: 5, hours: null, from: '07:00', to: '17:30' }],
            total_hours: 12,
          },
          { id: null, name: 'Nowak Adam', days: [], total_hours: null },
        ],
      },
      W,
      30,
    )
    expect(out.rows).toHaveLength(2)
    expect(out.rows[0]).toMatchObject({ worker_id: W[0].id, mode: 'exact', hours: 8 })
    expect(out.rows[1].days).toEqual([{ day: 5, hours: 10.5, from: '07:00', to: '17:30' }])
    expect(out.unmatched).toEqual(['Nowak Adam'])
    expect(out.mismatched).toHaveLength(1)
    expect(out.docPeriod).toBe('2026-11')
  })

  it('limit dzienny na wydruku obejmuje najdłuższy dzień z listy', () => {
    expect(dailyLimit({ mode: 'exact', max_daily: 8, days: [{ day: 1, hours: 10.5 }] })).toBe(11)
  })
})
