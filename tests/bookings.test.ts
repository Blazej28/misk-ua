import { describe, expect, it } from 'vitest'
import { localToUtc } from '@/lib/przechowalnia/core'
import {
  cleanSettings,
  daySlots,
  dueReminders,
  isFree,
  proposeSlots,
  type Busy,
  type Resource,
} from '@/lib/bookings/core'
import { interpretAppointmentReply, interpretReply } from '@/lib/bookings/reply'
import { fmtSlot } from '@/lib/bookings/texts'

// poniedziałek 14.12.2026 r., godz. 7:00 czasu lokalnego
const NOW = new Date(localToUtc('2026-12-14', '07:00')!)
const at = (date: string, time: string) => localToUtc(date, time)!
const settings = { hours: { from: '08:00', to: '17:00', days: [1, 2, 3, 4, 5] }, step_min: 30, lead_min: 60 }
const service = { duration_min: 60, buffer_min: 0, resource_ids: [] as string[] }
const r1: Resource = {
  id: '11111111-1111-1111-1111-111111111111',
  kind: 'station',
  name: 'Stanowisko 1',
  hours: null,
  active: true,
}
const r2: Resource = {
  id: '22222222-2222-2222-2222-222222222222',
  kind: 'station',
  name: 'Stanowisko 2',
  hours: null,
  active: true,
}

describe('dostępność', () => {
  it('siatka w godzinach pracy, usługa mieści się przed zamknięciem', () => {
    const s = daySlots({ date: '2026-12-15', settings, service, resources: [], busy: [], now: NOW })
    expect(s[0].start).toBe(at('2026-12-15', '08:00'))
    expect(s[s.length - 1].start).toBe(at('2026-12-15', '16:00'))
    expect(s.every(x => x.resource_id === null)).toBe(true)
  })

  it('weekend i lead time', () => {
    expect(daySlots({ date: '2026-12-19', settings, service, resources: [], busy: [], now: NOW })).toEqual([])
    const today = daySlots({
      date: '2026-12-14',
      settings,
      service,
      resources: [],
      busy: [],
      now: new Date(at('2026-12-14', '09:10')),
    })
    expect(today[0].start).toBe(at('2026-12-14', '10:30'))
  })

  it('bez zasobów: zajęty termin blokuje firmę (z przerwą po usłudze)', () => {
    const busy: Busy[] = [
      { resource_id: null, starts_at: at('2026-12-15', '10:00'), block_until: at('2026-12-15', '11:15') },
    ]
    const s = daySlots({ date: '2026-12-15', settings, service, resources: [], busy, now: NOW }).map(x => x.start)
    expect(s).not.toContain(at('2026-12-15', '09:30'))
    expect(s).not.toContain(at('2026-12-15', '11:00'))
    expect(s).toContain(at('2026-12-15', '11:30'))
    expect(s).toContain(at('2026-12-15', '09:00'))
  })

  it('dwa stanowiska: zajęte pierwsze → termin na drugim; oba zajęte → brak', () => {
    const b1: Busy = {
      resource_id: r1.id,
      starts_at: at('2026-12-15', '10:00'),
      block_until: at('2026-12-15', '11:00'),
    }
    const s = daySlots({ date: '2026-12-15', settings, service, resources: [r1, r2], busy: [b1], now: NOW })
    expect(s.find(x => x.start === at('2026-12-15', '10:00'))?.resource_id).toBe(r2.id)
    const b2 = { ...b1, resource_id: r2.id }
    const s2 = daySlots({ date: '2026-12-15', settings, service, resources: [r1, r2], busy: [b1, b2], now: NOW })
    expect(s2.find(x => x.start === at('2026-12-15', '10:00'))).toBeUndefined()
  })

  it('usługa tylko na wybranym zasobie i własne godziny zasobu', () => {
    const only2 = { ...service, resource_ids: [r2.id] }
    const short = { ...r2, hours: { from: '12:00', to: '15:00', days: [2] } }
    const s = daySlots({ date: '2026-12-15', settings, service: only2, resources: [r1, short], busy: [], now: NOW })
    expect(s.map(x => x.start)).toEqual([
      at('2026-12-15', '12:00'),
      at('2026-12-15', '12:30'),
      at('2026-12-15', '13:00'),
      at('2026-12-15', '13:30'),
      at('2026-12-15', '14:00'),
    ])
    expect(s.every(x => x.resource_id === r2.id)).toBe(true)
  })

  it('wizyta bez zasobu blokuje wszystkie stanowiska', () => {
    expect(
      isFree(r1.id, Date.parse(at('2026-12-15', '10:00')), Date.parse(at('2026-12-15', '11:00')), [
        { resource_id: null, starts_at: at('2026-12-15', '10:30'), block_until: at('2026-12-15', '11:00') },
      ]),
    ).toBe(false)
  })

  it('propozycja: terminy z różnych dni, z preferencją', () => {
    const p = proposeSlots({ settings, service, resources: [], busy: [], horizon: 14, count: 2, now: NOW })
    expect(p.map(x => x.start)).toEqual([at('2026-12-14', '08:00'), at('2026-12-15', '08:00')])
    const after = proposeSlots({
      settings,
      service,
      resources: [],
      busy: [],
      horizon: 14,
      count: 2,
      now: NOW,
      preference: { weekday: 4, timeFrom: '14:00' },
    })
    expect(after.map(x => x.start)).toEqual([at('2026-12-17', '14:00'), at('2026-12-24', '14:00')])
  })
})

describe('odpowiedzi klientów', () => {
  const slots = [
    { start: at('2026-12-16', '10:00'), resource_id: null },
    { start: at('2026-12-17', '14:30'), resource_id: null },
  ]
  it('przykład z zadania: tekst wiadomości', () => {
    expect(fmtSlot(slots[0].start)).toBe('у середу 16.12 о 10:00')
  })
  it.each([
    ['1', 0],
    ['2', 1],
    ['Будь ласка, другий', 1],
    ['середа', 0],
    ['У четвер підходить', 1],
    ['о 10', 0],
    ['14:30', 1],
    ['14.30 ок', 1],
    ['Може бути четвер 14:30, дякую', 1],
    ['16.12', 0],
  ])('„%s” → termin %i', (text, index) => {
    expect(interpretReply(text, slots, NOW)).toEqual({ kind: 'pick', index })
  })
  it('niejednoznaczne → prośba o doprecyzowanie', () => {
    expect(interpretReply('так', slots, NOW).kind).toBe('unclear')
    expect(interpretReply('все одно', slots, NOW).kind).toBe('unclear')
    expect(interpretReply('', slots, NOW).kind).toBe('unclear')
  })
  it('„tak” przy jednym terminie (zwolniony termin) → wybór', () => {
    expect(interpretReply('Так, беру', [slots[0]], NOW)).toEqual({ kind: 'pick', index: 0 })
  })
  it('inny termin → preferencja', () => {
    expect(interpretReply('А пʼятниця після 15?', slots, NOW)).toEqual({
      kind: 'prefer',
      preference: { weekday: 5, timeFrom: '15:00' },
    })
    expect(interpretReply('Краще інший час', slots, NOW)).toEqual({ kind: 'prefer', preference: {} })
    expect(interpretReply('завтра зранку', slots, NOW)).toEqual({
      kind: 'prefer',
      preference: { date: '2026-12-15', timeTo: '12:00' },
    })
  })
  it('odmowa i rezygnacja', () => {
    expect(interpretReply('Жоден не підходить', slots, NOW).kind).toBe('decline')
    expect(interpretReply('Скасовую', slots, NOW).kind).toBe('cancel')
  })
  it('przeczenie z kryterium nie jest zgadywane', () => {
    expect(interpretReply('ні, не середа, може четвер', slots, NOW).kind).toBe('unclear')
  })
  it('odpowiedź na przypomnienie', () => {
    expect(interpretAppointmentReply('Так, буду', NOW).kind).toBe('confirm')
    expect(interpretAppointmentReply('Мушу скасувати', NOW).kind).toBe('cancel')
    expect(interpretAppointmentReply('Можна перенести на пʼятницю?', NOW)).toEqual({
      kind: 'prefer',
      preference: { weekday: 5 },
    })
  })
})

describe('ustawienia i przypomnienia', () => {
  it('czyści ustawienia', () => {
    const s = cleanSettings({
      step_min: 1,
      reminder_hours: [2, 24, 24, 999],
      hours: { from: '09:00', to: '08:00', days: [1, 9] },
    })
    expect(s.step_min).toBe(5)
    expect(s.reminder_hours).toEqual([24, 2])
    expect(s.hours).toEqual({ from: '09:00', to: '17:00', days: [1] })
  })
  it('przypomnienie 24 h i 2 h przed, bez przypomnienia dla świeżej rezerwacji', () => {
    const a = { starts_at: at('2026-12-15', '10:00'), created_at: at('2026-12-10', '10:00') }
    expect(dueReminders(a, [24, 2], new Date(at('2026-12-14', '10:30')))).toEqual([24])
    expect(dueReminders(a, [24, 2], new Date(at('2026-12-15', '08:30')))).toEqual([2])
    expect(dueReminders(a, [24, 2], new Date(at('2026-12-13', '10:30')))).toEqual([])
    expect(
      dueReminders({ ...a, created_at: at('2026-12-15', '08:15') }, [24, 2], new Date(at('2026-12-15', '08:30'))),
    ).toEqual([])
  })
})
