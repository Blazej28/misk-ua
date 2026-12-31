/**
 * Przechowalnia opon – logika bez bazy (testowana w tests/przechowalnia.test.ts).
 * Wspólna dla PL, SK i UA.
 */
import { normalizeSearchText } from '@/lib/search-text'
import { COUNTRY } from './country'

export type Season = 'summer' | 'winter' | 'all_season'
export type SetStatus = 'stored' | 'released' | 'disposed'
export type Condition = 'new' | 'good' | 'fair' | 'worn' | 'damaged'
export type Rims = 'none' | 'steel' | 'alloy'
export type Channel = 'sms' | 'email' | 'whatsapp'
export type ChargeStatus = 'unpaid' | 'paid' | 'cancelled'
export type AppointmentStatus = 'requested' | 'confirmed' | 'done' | 'cancelled'
export type AppointmentKind = 'swap' | 'storage' | 'release' | 'other'

export const SEASONS: Season[] = ['winter', 'summer', 'all_season']
export const CONDITIONS: Condition[] = ['new', 'good', 'fair', 'worn', 'damaged']
export const RIMS: Rims[] = ['none', 'steel', 'alloy']
export const CHANNELS: Channel[] = ['sms', 'email', 'whatsapp']
export const APPOINTMENT_KINDS: AppointmentKind[] = ['swap', 'storage', 'release', 'other']

export interface BookingHours {
  from: string
  to: string
  days: number[]
  slot: number
}

export interface TireSettings {
  company_id?: string
  price_season: number
  vat_rate: string
  storage_months: number
  spring_reminder: string
  autumn_reminder: string
  min_tread_summer: number
  min_tread_winter: number
  storage_end_days: number
  booking_enabled: boolean
  booking_hours: BookingHours
  auto_email: boolean
  auto_sms: boolean
  number_prefix: string
  next_number: number
}

export const DEFAULT_SETTINGS: TireSettings = {
  price_season: 0,
  vat_rate: COUNTRY.defaultVat,
  storage_months: 6,
  spring_reminder: COUNTRY.springReminder,
  autumn_reminder: COUNTRY.autumnReminder,
  min_tread_summer: COUNTRY.minTreadSummer,
  min_tread_winter: COUNTRY.minTreadWinter,
  storage_end_days: 14,
  booking_enabled: true,
  booking_hours: { from: '08:00', to: '17:00', days: [1, 2, 3, 4, 5], slot: 30 },
  auto_email: true,
  auto_sms: false,
  number_prefix: COUNTRY.numberPrefix,
  next_number: 1,
}

// ───────────────────────── pola i formaty ─────────────────────────

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

export function str(v: unknown, max = 500): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim().slice(0, max)
  return s || null
}

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Tablica rejestracyjna do porównań: wielkie litery, bez spacji i myślników. */
export function normPlate(v: unknown): string {
  return String(v ?? '')
    .toUpperCase()
    .replace(/[\s\-_.]/g, '')
    .slice(0, 15)
}

/** Telefon jako cyfry z numerem kierunkowym kraju (do SMS i wa.me); null = nieprawidłowy. */
export function phoneDigits(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.length === COUNTRY.phoneLocalDigits) d = `${COUNTRY.phoneCc}${d}`
  else if (d.length === COUNTRY.phoneLocalDigits + 1 && d.startsWith('0')) d = `${COUNTRY.phoneCc}${d.slice(1)}`
  return d.length >= 10 && d.length <= 15 ? d : null
}

export function validEmail(v: unknown): string | null {
  const s = String(v ?? '')
    .trim()
    .toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : null
}

/** Numer kompletu, np. OP-2026-0007. */
export function setNumber(prefix: string, year: number, n: number): string {
  const p = (prefix || COUNTRY.numberPrefix).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 6) || COUNTRY.numberPrefix
  return `${p}-${year}-${String(n).padStart(4, '0')}`
}

export interface LocationLike {
  sector: string
  rack?: string | null
  shelf?: string | null
}

/** Kod miejsca w magazynie: „A-3-2” (sektor-regał-półka). */
export function locationCode(l: LocationLike | null | undefined): string {
  if (!l) return ''
  return [l.sector, l.rack, l.shelf]
    .map(x => String(x ?? '').trim())
    .filter(Boolean)
    .join('-')
}

/** Lista miejsc do dodania hurtowo: sektor, regały od–do, półki od–do. */
export function expandLocations(sector: string, racks: [number, number], shelves: [number, number]): LocationLike[] {
  const s = sector.trim().slice(0, 20)
  if (!s) return []
  const [r1, r2] = [Math.max(1, Math.min(racks[0], racks[1])), Math.min(200, Math.max(racks[0], racks[1]))]
  const [p1, p2] = [Math.max(1, Math.min(shelves[0], shelves[1])), Math.min(50, Math.max(shelves[0], shelves[1]))]
  const out: LocationLike[] = []
  for (let r = r1; r <= r2; r++)
    for (let p = p1; p <= p2; p++) out.push({ sector: s, rack: String(r), shelf: String(p) })
  return out.slice(0, 2000)
}

/** Głębokości bieżnika (mm) z pól formularza; puste pomijane, wartości 0–20. */
export function cleanTread(v: unknown): number[] {
  const arr = Array.isArray(v) ? v : String(v ?? '').split(/[;\s/]+/)
  return arr
    .map(num)
    .filter((n): n is number => n !== null && n >= 0 && n <= 20)
    .map(n => Math.round(n * 10) / 10)
    .slice(0, 12)
}

export function minTread(tread: readonly number[] | null | undefined): number | null {
  const t = (tread ?? []).filter(n => Number.isFinite(n))
  return t.length ? Math.min(...t) : null
}

/** Próg bieżnika dla sezonu (całoroczne jak zimowe). */
export function treadThreshold(season: Season, s: Pick<TireSettings, 'min_tread_summer' | 'min_tread_winter'>): number {
  return season === 'summer' ? Number(s.min_tread_summer) : Number(s.min_tread_winter)
}

/** Czy klientowi trzeba polecić nowe opony: bieżnik poniżej progu albo stan „zużyte” / „uszkodzone”. */
export function needsReplacement(
  set: { season: Season; tread_mm?: readonly number[] | null; condition?: Condition | null },
  s: Pick<TireSettings, 'min_tread_summer' | 'min_tread_winter'>,
): boolean {
  if (set.condition === 'worn' || set.condition === 'damaged') return true
  const m = minTread(set.tread_mm)
  return m !== null && m < treadThreshold(set.season, s)
}

/** Wiek opony z kodu DOT (ostatnie 4 cyfry: tydzień i rok, np. 2319 = 23. tydzień 2019). */
export function dotAgeYears(dot: string | null | undefined, now = new Date()): number | null {
  const codes = String(dot ?? '').match(/\d{4}/g)
  if (!codes?.length) return null
  const ages = codes
    .map(c => {
      const week = Number(c.slice(0, 2))
      const year = 2000 + Number(c.slice(2))
      if (week < 1 || week > 53 || year > now.getFullYear()) return null
      return (now.getTime() - Date.UTC(year, 0, 1 + (week - 1) * 7)) / (365.25 * 86400000)
    })
    .filter((a): a is number => a !== null && a >= 0)
  return ages.length ? Math.floor(Math.max(...ages)) : null
}

// ───────────────────────── daty ─────────────────────────

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Dzisiejsza data w strefie kraju (YYYY-MM-DD). */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: COUNTRY.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Dzień (YYYY-MM-DD) chwili w strefie kraju. */
export function localDay(iso: string): string {
  return todayLocal(new Date(iso))
}

export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  t.setUTCDate(Math.min(d, last))
  return isoDate(t)
}

export function addDays(date: string, days: number): string {
  const t = new Date(`${date.slice(0, 10)}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + days)
  return isoDate(t)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000)
}

/** Sezon przechowywania z daty przyjęcia: wrzesień–luty = zima (rok/rok+1), marzec–sierpień = lato. */
export function stayPeriod(receivedDate: string): { kind: 'winter' | 'summer'; year: number; label: string } {
  const [y, m] = receivedDate.slice(0, 10).split('-').map(Number)
  if (m >= 9) return { kind: 'winter', year: y, label: `${y}/${String((y + 1) % 100).padStart(2, '0')}` }
  if (m <= 2) return { kind: 'winter', year: y - 1, label: `${y - 1}/${String(y % 100).padStart(2, '0')}` }
  return { kind: 'summer', year: y, label: String(y) }
}

/** MM-DD → poprawny format albo null. */
export function cleanMonthDay(v: unknown): string | null {
  const m = String(v ?? '')
    .trim()
    .match(/^(\d{1,2})[-./](\d{1,2})$/)
  if (!m) return null
  const mm = Number(m[1])
  const dd = Number(m[2])
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  return `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

/**
 * Przypomnienie sezonowe na dziś: od dnia z ustawień przez 30 dni (cron codziennie, dubli pilnuje klucz).
 * Wiosna → klienci z przechowywanymi oponami LETNIMI, jesień → z ZIMOWYMI.
 */
export function seasonReminderToday(
  today: string,
  s: Pick<TireSettings, 'spring_reminder' | 'autumn_reminder'>,
): { key: string; season: Season; kind: 'spring' | 'autumn' } | null {
  const y = Number(today.slice(0, 4))
  for (const [kind, md, season] of [
    ['spring', s.spring_reminder, 'summer'],
    ['autumn', s.autumn_reminder, 'winter'],
  ] as const) {
    const start = `${y}-${cleanMonthDay(md) ?? (kind === 'spring' ? '03-01' : '10-01')}`
    const d = daysBetween(start, today)
    if (d >= 0 && d < 30) return { key: `season:${y}-${kind}`, season, kind }
  }
  return null
}

/** Koniec okresu przechowywania w ciągu `days` dni i jeszcze bez powiadomienia o tej dacie. */
export function storageEndDue(
  set: { status: SetStatus; storage_until: string | null; end_notified_for: string | null },
  today: string,
  days: number,
): boolean {
  if (set.status !== 'stored' || !set.storage_until) return false
  if (set.end_notified_for === set.storage_until) return false
  return daysBetween(today, set.storage_until) <= days
}

// ───────────────────────── rezerwacje ─────────────────────────

/** Przesunięcie strefy kraju względem UTC (minuty) w danej chwili. */
function tzOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: COUNTRY.timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at)
  const g = (t: string) => Number(parts.find(p => p.type === t)?.value)
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'))
  return Math.round((asUtc - at.getTime()) / 60000)
}

/** Data i godzina w strefie kraju → ISO UTC. */
export function localToUtc(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const guess = new Date(`${date}T${time}:00Z`)
  if (Number.isNaN(guess.getTime())) return null
  const off = tzOffsetMinutes(guess)
  const t = new Date(guess.getTime() - off * 60000)
  return Number.isNaN(t.getTime()) ? null : t.toISOString()
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export function cleanHours(v: unknown): BookingHours {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<BookingHours>
  const t = (x: unknown, d: string) => (typeof x === 'string' && /^\d{2}:\d{2}$/.test(x) ? x : d)
  const days = Array.isArray(o.days)
    ? [...new Set(o.days.map(Number).filter(n => n >= 0 && n <= 6))]
    : DEFAULT_SETTINGS.booking_hours.days
  const slot = [15, 20, 30, 45, 60, 90, 120].includes(Number(o.slot)) ? Number(o.slot) : 30
  return { from: t(o.from, '08:00'), to: t(o.to, '17:00'), days, slot }
}

/**
 * Wolne godziny rezerwacji w danym dniu (strefa kraju): wg godzin pracy i długości wizyty,
 * bez godzin zajętych przez inne wizyty (poza anulowanymi) i bez godzin, które już minęły.
 */
export function freeSlots(
  date: string,
  hours: BookingHours,
  taken: { starts_at: string; duration_min: number; status: string }[],
  now = new Date(),
): string[] {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
  if (!hours.days.includes(dow)) return []
  const out: string[] = []
  const busy = taken
    .filter(a => a.status !== 'cancelled')
    .map(a => [Date.parse(a.starts_at), Date.parse(a.starts_at) + a.duration_min * 60000] as const)
  for (let m = toMin(hours.from); m + hours.slot <= toMin(hours.to); m += hours.slot) {
    const iso = localToUtc(date, toHHMM(m))
    if (!iso) continue
    const s = Date.parse(iso)
    const e = s + hours.slot * 60000
    if (s <= now.getTime() + 60 * 60000) continue
    if (busy.some(([bs, be]) => s < be && e > bs)) continue
    out.push(toHHMM(m))
  }
  return out
}

// ───────────────────────── magazyn i panel ─────────────────────────

export interface OccupancyInput {
  locations: { id: string; capacity: number; active: boolean }[]
  sets: { location_id: string | null; status: SetStatus }[]
}

export function occupancy({ locations, sets }: OccupancyInput) {
  const used = new Map<string, number>()
  let withoutPlace = 0
  for (const s of sets) {
    if (s.status !== 'stored') continue
    if (!s.location_id) withoutPlace++
    else used.set(s.location_id, (used.get(s.location_id) ?? 0) + 1)
  }
  const active = locations.filter(l => l.active)
  const capacity = active.reduce((a, l) => a + Math.max(1, l.capacity), 0)
  const occupied = active.reduce((a, l) => a + Math.min(Math.max(1, l.capacity), used.get(l.id) ?? 0), 0)
  const freePlaces = active.filter(l => (used.get(l.id) ?? 0) < Math.max(1, l.capacity)).length
  return { capacity, occupied, free: Math.max(0, capacity - occupied), freePlaces, withoutPlace, used }
}

/** Kwota netto z brutto przy stawce VAT („zw”, „0” = bez VAT). */
export function netFromGross(gross: number, vat: string): number {
  const r = Number(vat)
  if (!Number.isFinite(r) || r <= 0) return Math.round(gross * 100) / 100
  return Math.round((gross / (1 + r / 100)) * 100) / 100
}

/** Cena za sezon: komplet → klient → ustawienia firmy. */
export function seasonPrice(
  set: { price_season?: number | null },
  customer: { price_season?: number | null },
  s: { price_season: number },
): number {
  for (const v of [set.price_season, customer.price_season, s.price_season]) {
    const n = Number(v)
    if (v !== null && v !== undefined && Number.isFinite(n) && n >= 0) return Math.round(n * 100) / 100
  }
  return 0
}

/** Wyszukiwanie po nazwisku, telefonie, rejestracji, numerze kompletu i rozmiarze. */
export function matchesQuery(fields: (string | null | undefined)[], q: string): boolean {
  const query = normalizeSearchText(q)
  if (!query) return true
  const hay = normalizeSearchText(fields.filter(Boolean).join(' '))
  const plateQ = normPlate(q)
  const digitsQ = q.replace(/\D/g, '')
  return (
    query.split(' ').every(w => hay.includes(w)) ||
    (plateQ.length >= 3 && fields.some(f => normPlate(f).includes(plateQ))) ||
    (digitsQ.length >= 5 &&
      fields.some(f =>
        String(f ?? '')
          .replace(/\D/g, '')
          .includes(digitsQ),
      ))
  )
}

/** Link wa.me z gotową wiadomością (wysyła użytkownik ze swojego WhatsAppa). */
export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const d = phoneDigits(phone)
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : null
}

export function smsLink(phone: string | null | undefined, text: string): string | null {
  const d = phoneDigits(phone)
  return d ? `sms:+${d}?body=${encodeURIComponent(text)}` : null
}
