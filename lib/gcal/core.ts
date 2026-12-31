/**
 * Kalendarz Google – czyste funkcje (bez sieci i bazy): dane spotkania, strefa czasowa, opis wydarzeń.
 * Plik identyczny w PL, SK i UA (testy: tests/gcal-core.test.ts).
 */

export interface CalEventInput {
  title: string
  /** RRRR-MM-DD (dzień początku) */
  date: string
  /** GG:MM; brak przy całym dniu */
  start?: string | null
  /** GG:MM; brak = start + 60 min */
  end?: string | null
  /** Dzień końca, gdy inny niż `date` (np. spotkanie do 1:00 w nocy) */
  endDate?: string | null
  allDay?: boolean
  location?: string | null
  description?: string | null
}

/** Wydarzenie z Google (tylko pola, których używamy). */
export interface GoogleEvent {
  id?: string
  status?: string
  summary?: string
  location?: string
  description?: string
  htmlLink?: string
  start?: { date?: string; dateTime?: string; timeZone?: string }
  end?: { date?: string; dateTime?: string; timeZone?: string }
  extendedProperties?: { private?: Record<string, string> }
}

export const isDate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)

const clean = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim()
        .slice(0, max)
    : ''

/** Godzina „9:5”, „9.30”, „930” → „09:30” (albo null). */
export function normTime(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = /^\s*(\d{1,2})(?:[:.h ]?(\d{2}))?\s*$/.exec(v)
  if (!m) return null
  const t = `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`
  return isTime(t) ? t : null
}

/** Dzień + minuty (przez północ i koniec miesiąca). */
export function addMinutes(date: string, time: string, minutes: number): { date: string; time: string } {
  const [h, m] = time.split(':').map(Number)
  const d = new Date(
    Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, m) + minutes * 60000,
  )
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) }
}

export const nextDay = (date: string) => addMinutes(date, '00:00', 1440).date

/** Sprawdzone dane spotkania albo błąd (klucz tekstu). */
export function cleanEventInput(
  raw: Partial<Record<keyof CalEventInput, unknown>>,
): { ok: true; event: CalEventInput } | { ok: false; error: 'input' | 'endBeforeStart' } {
  const title = clean(raw.title, 200)
  const date = isDate(raw.date) ? raw.date : null
  const allDay = raw.allDay === true || (!raw.start && raw.allDay !== false && !!date && !raw.end)
  const start = allDay ? null : normTime(raw.start)
  if (!title || !date || (!allDay && !start)) return { ok: false, error: 'input' }
  let end = allDay ? null : normTime(raw.end)
  let endDate = isDate(raw.endDate) ? raw.endDate : date
  if (!allDay && start) {
    if (!end) {
      const e = addMinutes(date, start, 60)
      end = e.time
      endDate = e.date
    } else if (endDate === date && end <= start) {
      // „22:00–1:00” = do następnego dnia; „10:00–9:00” = pomyłka
      if (end < '06:00' && start >= '18:00') endDate = nextDay(date)
      else return { ok: false, error: 'endBeforeStart' }
    }
  }
  if (endDate < date) return { ok: false, error: 'endBeforeStart' }
  return {
    ok: true,
    event: {
      title,
      date,
      start,
      end,
      endDate,
      allDay,
      location: clean(raw.location, 300) || null,
      description: clean(raw.description, 4000) || null,
    },
  }
}

/** Treść wydarzenia dla Google Calendar API (czas lokalny + strefa – Google sam liczy przesunięcie i zmianę czasu). */
export function toGoogleEvent(e: CalEventInput, timeZone: string, extra?: Record<string, string>): GoogleEvent {
  const body: GoogleEvent = {
    summary: e.title,
    ...(e.location ? { location: e.location } : {}),
    ...(e.description ? { description: e.description } : {}),
    start: e.allDay || !e.start ? { date: e.date } : { dateTime: `${e.date}T${e.start}:00`, timeZone },
    end:
      e.allDay || !e.start
        ? { date: nextDay(e.endDate && e.endDate > e.date ? e.endDate : e.date) }
        : { dateTime: `${e.endDate ?? e.date}T${e.end}:00`, timeZone },
  }
  if (extra && Object.keys(extra).length) body.extendedProperties = { private: extra }
  return body
}

/** Przesunięcie strefy (minuty) w danej chwili, np. Europe/Warsaw zimą = 60. */
export function tzOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at)
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'))
  return Math.round((asUtc - at.getTime()) / 60000)
}

/** Czas lokalny w strefie → chwila (Date). */
export function zonedToDate(date: string, time: string, timeZone: string): Date {
  const [h, m] = time.split(':').map(Number)
  const guess = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, m)
  let off = tzOffsetMinutes(new Date(guess), timeZone)
  // drugi krok na zmianie czasu (godzina tuż po przestawieniu zegarków)
  off = tzOffsetMinutes(new Date(guess - off * 60000), timeZone)
  return new Date(guess - off * 60000)
}

/** Dzień i godzina chwili w strefie. */
export function localParts(at: Date, timeZone: string): { date: string; time: string } {
  const s = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at)
  const m = /(\d{4}-\d{2}-\d{2}),?\s*(\d{2}):(\d{2})/.exec(s)
  return m
    ? { date: m[1], time: `${m[2] === '24' ? '00' : m[2]}:${m[3]}` }
    : { date: at.toISOString().slice(0, 10), time: at.toISOString().slice(11, 16) }
}

/** Początek i koniec wydarzenia jako chwile (cały dzień = od północy do północy w strefie). */
export function eventRange(e: GoogleEvent, timeZone: string): { start: Date; end: Date; allDay: boolean } | null {
  if (e.start?.dateTime) {
    const start = new Date(e.start.dateTime)
    const end = e.end?.dateTime ? new Date(e.end.dateTime) : new Date(start.getTime() + 3600000)
    return Number.isNaN(start.getTime()) ? null : { start, end, allDay: false }
  }
  if (e.start?.date && isDate(e.start.date)) {
    const endDay = e.end?.date && isDate(e.end.date) ? e.end.date : nextDay(e.start.date)
    return {
      start: zonedToDate(e.start.date, '00:00', timeZone),
      end: zonedToDate(endDay, '00:00', timeZone),
      allDay: true,
    }
  }
  return null
}

export const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) => aStart < bEnd && bStart < aEnd

/** Wydarzenia z Google nachodzące na dany czas (bez odwołanych i bez całodniowych). */
export function conflictsWith(
  events: GoogleEvent[],
  start: Date,
  end: Date,
  timeZone: string,
  skipId?: string | null,
): GoogleEvent[] {
  return events.filter(ev => {
    if (ev.status === 'cancelled' || (skipId && ev.id === skipId)) return false
    const r = eventRange(ev, timeZone)
    return !!r && !r.allDay && overlaps(start, end, r.start, r.end)
  })
}

/** „pt 12.12 10:00–11:00” / „pt 12.12 (cały dzień)” w języku wersji. */
export function whenLabel(e: GoogleEvent, timeZone: string, locale: string, allDayWord: string): string {
  const r = eventRange(e, timeZone)
  if (!r) return ''
  const day = new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: '2-digit', month: '2-digit' }).format(
    r.start,
  )
  if (r.allDay) return `${day} (${allDayWord})`
  const t = (d: Date) =>
    new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  return `${day} ${t(r.start)}–${t(r.end)}`
}

/** Opis spotkania z formularza / MiSKI: „pt 12.12 10:00–11:00”. */
export function inputWhenLabel(e: CalEventInput, timeZone: string, locale: string, allDayWord: string): string {
  return whenLabel(toGoogleEvent(e, timeZone), timeZone, locale, allDayWord)
}

/** Lista wydarzeń dla MiSKI (krótko, jedna linia na wydarzenie). */
export function eventLines(events: GoogleEvent[], timeZone: string, locale: string, allDayWord: string): string[] {
  return events
    .filter(e => e.status !== 'cancelled')
    .map(
      e =>
        `- ${whenLabel(e, timeZone, locale, allDayWord)}: ${e.summary || '(bez tytułu)'}${e.location ? ` @ ${e.location}` : ''}`,
    )
}

/** Klucz wizyty z maila rezerwacji: numer rezerwacji, a bez niego klient + usługa (ten sam klient i usługa = ta sama wizyta). */
export function bookingKey(b: {
  bookingId?: string | null
  client?: string | null
  service?: string | null
}): string | null {
  const norm = (s: string | null | undefined) =>
    (s ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const id = norm(b.bookingId).replace(/\s+/g, '')
  if (id.length >= 3) return `id:${id}`
  const c = norm(b.client)
  if (!c) return null
  return `c:${c}|${norm(b.service)}`.slice(0, 300)
}
