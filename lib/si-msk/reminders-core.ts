/**
 * Przypomnienia MiSKi („przypomnij mi 18. o ZUS”) – część bez bazy: czas lokalny kraju ↔ UTC.
 * Plik identyczny w PL, SK i UA (strefa czasowa z assistant-actions-texts.ts).
 */

/** Przesunięcie strefy w minutach w danej chwili (np. Europe/Warsaw zimą = 60). */
function tzOffsetMinutes(at: Date, timeZone: string): number {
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
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return Math.round((asUtc - at.getTime()) / 60000)
}

/** Data „RRRR-MM-DD” i godzina „GG:MM” w strefie kraju → chwila UTC. null = zły format. */
export function localToUtc(date: string, time: string | null | undefined, timeZone: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '')
  const t = /^(\d{1,2}):(\d{2})$/.exec(time?.trim() || '08:00')
  if (!d || !t) return null
  const [y, m, day, h, min] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])]
  if (m < 1 || m > 12 || day < 1 || day > 31 || h > 23 || min > 59) return null
  const guess = new Date(Date.UTC(y, m - 1, day, h, min))
  // dwa przybliżenia wystarczą także przy zmianie czasu letni/zimowy
  const first = new Date(guess.getTime() - tzOffsetMinutes(guess, timeZone) * 60000)
  const out = new Date(guess.getTime() - tzOffsetMinutes(first, timeZone) * 60000)
  return Number.isNaN(out.getTime()) ? null : out
}

/** Chwila UTC → „18.12.2026, 08:00” w strefie kraju. */
export function formatLocal(at: Date | string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at))
}

/** Tekst przypomnienia: bez znaków sterujących, 2–300 znaków. */
export function cleanReminderText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const t = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
  return t.length >= 2 ? t : null
}

/** Przypomnienie musi być w przyszłości (z zapasem 1 min) i najwyżej rok naprzód. */
export function reminderTimeOk(at: Date, now = new Date()): boolean {
  return at.getTime() > now.getTime() + 60_000 && at.getTime() < now.getTime() + 366 * 86400000
}

/** Dzień i godzina w strefie kraju (brief poranny): date „RRRR-MM-DD”, hour 0–23, weekday 0 = niedziela. */
export function localParts(at: Date, timeZone: string): { date: string; hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    weekday: 'short',
  }).formatToParts(at)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), weekday: wd }
}
