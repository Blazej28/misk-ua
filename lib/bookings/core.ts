/**
 * Wizyty i rezerwacje – logika bez bazy (testy: tests/bookings.test.ts). Wspólna dla PL, SK i UA.
 * Daty i godziny liczymy w strefie czasowej kraju (te same pomocnicze funkcje co Przechowalnia opon).
 */
import { addDays, localDay, localToUtc, todayLocal } from '@/lib/przechowalnia/core'

export type Channel = 'sms' | 'whatsapp' | 'email'
export type ResourceKind = 'employee' | 'station' | 'device'
export type AppointmentStatus = 'confirmed' | 'done' | 'cancelled' | 'no_show'
export type OfferStatus = 'open' | 'accepted' | 'declined' | 'expired' | 'cancelled'

export const CHANNELS: Channel[] = ['whatsapp', 'sms', 'email']
export const RESOURCE_KINDS: ResourceKind[] = ['employee', 'station', 'device']

export interface Hours {
  from: string
  to: string
  days: number[]
}

export interface BookingSettings {
  hours: Hours
  step_min: number
  lead_min: number
  horizon_days: number
  offer_count: number
  offer_valid_hours: number
  reminder_hours: number[]
  cancel_until_hours: number
  ai_replies: boolean
  tire_resource_id: string | null
}

export const DEFAULT_SETTINGS: BookingSettings = {
  hours: { from: '08:00', to: '17:00', days: [1, 2, 3, 4, 5] },
  step_min: 15,
  lead_min: 60,
  horizon_days: 21,
  offer_count: 2,
  offer_valid_hours: 48,
  reminder_hours: [24],
  cancel_until_hours: 2,
  ai_replies: true,
  tire_resource_id: null,
}

export interface Resource {
  id: string
  kind: ResourceKind
  name: string
  hours: Hours | null
  active: boolean
}

export interface Service {
  id: string
  name: string
  duration_min: number
  buffer_min: number
  resource_ids: string[]
  active: boolean
}

/** Zajęty czas: wizyta (do końca przerwy po usłudze) albo wymiana opon z Przechowalni. */
export interface Busy {
  resource_id: string | null
  starts_at: string
  block_until: string
}

export interface Slot {
  start: string
  resource_id: string | null
}

// ───────────────────────── pola ─────────────────────────

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)

export function str(v: unknown, max = 500): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim().slice(0, max)
  return s || null
}

export function int(v: unknown, min: number, max: number, def: number): number {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

export function cleanHours(v: unknown, fallback: Hours = DEFAULT_SETTINGS.hours): Hours {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const from = isTime(o.from) ? o.from : fallback.from
  const to = isTime(o.to) && o.to > from ? o.to : fallback.to > from ? fallback.to : '23:59'
  const days = Array.isArray(o.days)
    ? [...new Set(o.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : fallback.days
  return { from, to, days }
}

export function cleanSettings(v: Record<string, unknown>, base: BookingSettings = DEFAULT_SETTINGS): BookingSettings {
  const rem = Array.isArray(v.reminder_hours) ? v.reminder_hours : base.reminder_hours
  return {
    hours: cleanHours(v.hours ?? base.hours),
    step_min: int(v.step_min ?? base.step_min, 5, 120, base.step_min),
    lead_min: int(v.lead_min ?? base.lead_min, 0, 10080, base.lead_min),
    horizon_days: int(v.horizon_days ?? base.horizon_days, 1, 180, base.horizon_days),
    offer_count: int(v.offer_count ?? base.offer_count, 1, 5, base.offer_count),
    offer_valid_hours: int(v.offer_valid_hours ?? base.offer_valid_hours, 1, 336, base.offer_valid_hours),
    reminder_hours: [...new Set(rem.map(Number).filter(h => Number.isInteger(h) && h >= 1 && h <= 168))]
      .sort((a, b) => b - a)
      .slice(0, 3),
    cancel_until_hours: int(v.cancel_until_hours ?? base.cancel_until_hours, 0, 168, base.cancel_until_hours),
    ai_replies: typeof v.ai_replies === 'boolean' ? v.ai_replies : base.ai_replies,
    tire_resource_id:
      v.tire_resource_id === null || v.tire_resource_id === ''
        ? null
        : isUuid(v.tire_resource_id)
          ? v.tire_resource_id
          : base.tire_resource_id,
  }
}

// ───────────────────────── czas ─────────────────────────

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}
export const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Godzina (HH:MM) chwili w strefie kraju. */
export function localTime(iso: string): string {
  const d = localDay(iso)
  const midnight = localToUtc(d, '00:00')
  if (!midnight) return '00:00'
  // różnica od lokalnej północy (zmiana czasu w nocy nie wypada w godzinach pracy)
  return toHHMM(Math.round((Date.parse(iso) - Date.parse(midnight)) / 60000))
}

export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

export function endOf(start: string, minutes: number): string {
  return new Date(Date.parse(start) + minutes * 60000).toISOString()
}

export function overlapsBusy(start: number, end: number, b: Busy) {
  return start < Date.parse(b.block_until) && end > Date.parse(b.starts_at)
}

// ───────────────────────── dostępność ─────────────────────────

/** Zasoby, które mogą wykonać usługę (puste resource_ids = każdy aktywny zasób). */
export function eligibleResources(service: Pick<Service, 'resource_ids'>, resources: Resource[]): Resource[] {
  const active = resources.filter(r => r.active)
  if (!service.resource_ids?.length) return active
  return active.filter(r => service.resource_ids.includes(r.id))
}

/** Czy zasób (albo cała firma, gdy resourceId = null) jest wolny w przedziale. Wizyty bez zasobu blokują wszystkich. */
export function isFree(resourceId: string | null, start: number, end: number, busy: Busy[]): boolean {
  return !busy.some(
    b => (resourceId === null || b.resource_id === null || b.resource_id === resourceId) && overlapsBusy(start, end, b),
  )
}

export interface SlotQuery {
  date: string
  settings: Pick<BookingSettings, 'hours' | 'step_min' | 'lead_min'>
  service: Pick<Service, 'duration_min' | 'buffer_min' | 'resource_ids'>
  resources: Resource[]
  busy: Busy[]
  /** Tylko ten zasób (np. klient chce do konkretnej fryzjerki). */
  resourceId?: string | null
  now?: Date
}

/**
 * Wolne terminy w danym dniu: dla każdej godziny siatki pierwszy wolny zasób, który może wykonać usługę.
 * Termin mieści się w godzinach pracy (koniec usługi ≤ zamknięcie), nie wcześniej niż lead_min od teraz.
 */
export function daySlots(q: SlotQuery): Slot[] {
  const now = (q.now ?? new Date()).getTime()
  const eligible = eligibleResources(q.service, q.resources).filter(r => !q.resourceId || r.id === q.resourceId)
  const noResources = q.resources.filter(r => r.active).length === 0
  if (!noResources && !eligible.length) return []
  const candidates: { id: string | null; hours: Hours }[] = noResources
    ? [{ id: null, hours: q.settings.hours }]
    : eligible.map(r => ({ id: r.id, hours: r.hours ?? q.settings.hours }))
  const dow = weekday(q.date)
  const dur = q.service.duration_min
  const block = dur + (q.service.buffer_min || 0)
  const step = Math.max(5, q.settings.step_min)
  const out: Slot[] = []
  const minStart = Math.min(...candidates.map(c => toMin(c.hours.from)))
  const maxEnd = Math.max(...candidates.map(c => toMin(c.hours.to)))
  for (let m = minStart; m + dur <= maxEnd; m += step) {
    const iso = localToUtc(q.date, toHHMM(m))
    if (!iso) continue
    const s = Date.parse(iso)
    if (s < now + q.settings.lead_min * 60000) continue
    const free = candidates.find(
      c =>
        c.hours.days.includes(dow) &&
        m >= toMin(c.hours.from) &&
        m + dur <= toMin(c.hours.to) &&
        isFree(c.id, s, s + block * 60000, q.busy),
    )
    if (free) out.push({ start: iso, resource_id: free.id })
  }
  return out
}

export interface Preference {
  date?: string | null
  weekday?: number | null
  timeFrom?: string | null
  timeTo?: string | null
  time?: string | null
}

export function matchesPreference(slot: Slot, p: Preference): boolean {
  const d = localDay(slot.start)
  const t = localTime(slot.start)
  if (p.date && d !== p.date) return false
  if (p.weekday !== null && p.weekday !== undefined && weekday(d) !== p.weekday) return false
  if (p.time && (p.time.length === 2 ? t.slice(0, 2) !== p.time : t !== p.time)) return false
  if (p.timeFrom && t < p.timeFrom) return false
  if (p.timeTo && t >= p.timeTo) return false
  return true
}

/**
 * Propozycja n terminów: najpierw najwcześniejszy termin z kolejnych różnych dni (klient ma wybór),
 * potem kolejne godziny. Szuka od fromDate przez horizon dni.
 */
export function proposeSlots(
  q: Omit<SlotQuery, 'date'> & { fromDate?: string; horizon: number; count: number; preference?: Preference },
): Slot[] {
  const start = q.fromDate && q.fromDate > todayLocal(q.now) ? q.fromDate : todayLocal(q.now)
  const perDay: Slot[][] = []
  for (let i = 0; i < q.horizon && perDay.length < q.count * 2; i++) {
    const date = addDays(start, i)
    if (q.preference?.date && date !== q.preference.date) continue
    const slots = daySlots({ ...q, date }).filter(s => !q.preference || matchesPreference(s, q.preference))
    if (slots.length) perDay.push(slots)
  }
  const out: Slot[] = []
  for (const day of perDay) {
    if (out.length >= q.count) break
    out.push(day[0])
  }
  // za mało różnych dni → dokładamy kolejne godziny (co najmniej godzinę później niż poprzednia propozycja tego dnia)
  for (const day of perDay) {
    for (const s of day) {
      if (out.length >= q.count) break
      if (out.some(o => o.start === s.start)) continue
      if (
        out.some(
          o =>
            localDay(o.start) === localDay(s.start) && Math.abs(Date.parse(o.start) - Date.parse(s.start)) < 60 * 60000,
        )
      )
        continue
      out.push(s)
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start))
}

/** Czy wizyta mieści się w dowolnych godzinach pracy (do zapisu ręcznego z panelu). */
export function withinHours(start: string, durationMin: number, hours: Hours): boolean {
  const d = localDay(start)
  const t = toMin(localTime(start))
  return hours.days.includes(weekday(d)) && t >= toMin(hours.from) && t + durationMin <= toMin(hours.to)
}

/** Przypomnienia do wysłania teraz: [godziny przed], gdy wizyta zaczyna się za ≤ h godzin, a była umówiona wcześniej niż h godzin przed. */
export function dueReminders(
  a: { starts_at: string; created_at: string },
  hours: number[],
  now = new Date(),
): number[] {
  const s = Date.parse(a.starts_at)
  const n = now.getTime()
  if (s <= n) return []
  const due = hours.filter(h => n >= s - h * 3600000 && Date.parse(a.created_at) < s - h * 3600000)
  // wysyłamy tylko najbliższe (gdy cron spóźni się o kilka godzin, nie wysyłamy dwóch naraz)
  return due.length ? [Math.min(...due)] : []
}

/** Czy klient może sam odwołać/przełożyć wizytę (do cancel_until_hours przed). */
export function clientCanChange(startsAt: string, cancelUntilHours: number, now = new Date()): boolean {
  return Date.parse(startsAt) - now.getTime() >= cancelUntilHours * 3600000
}

export function phoneKey(v: unknown): string | null {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length >= 7 ? d.slice(-9) : null
}
