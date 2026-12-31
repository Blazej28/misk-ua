import { describe, expect, it } from 'vitest'
import {
  addMinutes,
  bookingKey,
  cleanEventInput,
  conflictsWith,
  eventRange,
  normTime,
  toGoogleEvent,
  zonedToDate,
} from '@/lib/gcal/core'
import { looksLikeBookingMail } from '@/lib/gcal/booking-mail'

const TZ = 'Europe/Warsaw'

describe('Kalendarz Google – dane spotkania', () => {
  it('godziny w różnych zapisach', () => {
    expect(normTime('9:30')).toBe('09:30')
    expect(normTime('9.05')).toBe('09:05')
    expect(normTime('14')).toBe('14:00')
    expect(normTime('25:00')).toBeNull()
  })
  it('brak końca = +1 h, także przez północ', () => {
    const r = cleanEventInput({ title: 'Spotkanie', date: '2026-12-12', start: '23:30' })
    expect(r.ok && r.event.end).toBe('00:30')
    expect(r.ok && r.event.endDate).toBe('2026-12-13')
    expect(addMinutes('2026-12-31', '23:30', 60)).toEqual({ date: '2027-01-01', time: '00:30' })
  })
  it('błędy: bez tytułu / godziny, koniec przed początkiem', () => {
    expect(cleanEventInput({ title: '', date: '2026-12-12', start: '10:00' }).ok).toBe(false)
    expect(cleanEventInput({ title: 'X', date: '2026-12-12', start: '10:00', end: '09:00' })).toEqual({
      ok: false,
      error: 'endBeforeStart',
    })
    expect(cleanEventInput({ title: 'X', date: '2026-12-12', allDay: false })).toEqual({ ok: false, error: 'input' })
  })
  it('cały dzień i treść dla Google', () => {
    const r = cleanEventInput({ title: 'Urlop', date: '2026-12-24', allDay: true })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(toGoogleEvent(r.event, TZ)).toMatchObject({
      summary: 'Urlop',
      start: { date: '2026-12-24' },
      end: { date: '2026-12-25' },
    })
    const t = cleanEventInput({ title: 'Fryzjer', date: '2026-12-12', start: '10:00', end: '11:30', location: 'Salon' })
    if (!t.ok) throw new Error('bad')
    expect(toGoogleEvent(t.event, TZ, { misk: '1' })).toMatchObject({
      start: { dateTime: '2026-12-12T10:00:00', timeZone: TZ },
      end: { dateTime: '2026-12-12T11:30:00', timeZone: TZ },
      location: 'Salon',
      extendedProperties: { private: { misk: '1' } },
    })
  })
})

describe('Kalendarz Google – strefa czasowa i kolizje', () => {
  it('czas lokalny → UTC (zima i lato)', () => {
    expect(zonedToDate('2026-12-12', '10:00', TZ).toISOString()).toBe('2026-12-12T09:00:00.000Z')
    expect(zonedToDate('2026-07-01', '10:00', TZ).toISOString()).toBe('2026-07-01T08:00:00.000Z')
    expect(zonedToDate('2026-07-01', '10:00', 'Europe/Kyiv').toISOString()).toBe('2026-07-01T07:00:00.000Z')
  })
  it('kolizje bez całodniowych i odwołanych', () => {
    const events = [
      {
        id: 'a',
        summary: 'A',
        start: { dateTime: '2026-12-12T10:30:00+01:00' },
        end: { dateTime: '2026-12-12T11:00:00+01:00' },
      },
      {
        id: 'b',
        summary: 'B',
        start: { dateTime: '2026-12-12T11:00:00+01:00' },
        end: { dateTime: '2026-12-12T12:00:00+01:00' },
      },
      { id: 'c', summary: 'C', start: { date: '2026-12-12' }, end: { date: '2026-12-13' } },
      {
        id: 'd',
        summary: 'D',
        status: 'cancelled',
        start: { dateTime: '2026-12-12T10:00:00+01:00' },
        end: { dateTime: '2026-12-12T11:00:00+01:00' },
      },
    ]
    const hits = conflictsWith(
      events,
      zonedToDate('2026-12-12', '10:00', TZ),
      zonedToDate('2026-12-12', '11:00', TZ),
      TZ,
    )
    expect(hits.map(e => e.id)).toEqual(['a'])
    expect(eventRange(events[2], TZ)?.allDay).toBe(true)
  })
})

describe('Maile rezerwacji (Booksy)', () => {
  it('rozpoznaje maile Booksy, pomija inne', () => {
    expect(looksLikeBookingMail('no-reply@booksy.com', 'Nowa rezerwacja', '')).toBe(true)
    expect(looksLikeBookingMail('ja@gmail.com', 'Fwd: Nowa wizyta', 'Wiadomość od Booksy: Anna Nowak')).toBe(true)
    expect(looksLikeBookingMail('faktury@firma.pl', 'Faktura 12/2026', 'W załączniku faktura')).toBe(false)
  })
  it('klucz wizyty: numer rezerwacji, a bez niego klient + usługa', () => {
    expect(bookingKey({ bookingId: 'AB-123 45' })).toBe('id:ab12345')
    expect(bookingKey({ client: 'Anna  Nowak', service: 'Strzyżenie' })).toBe('c:anna nowak|strzyzenie')
    expect(bookingKey({ client: 'Ánna Nowak' })).toBe(bookingKey({ client: 'anna nowak' }))
    expect(bookingKey({})).toBeNull()
  })
})
