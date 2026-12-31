/**
 * Kilometrówka: ewidencja przebiegu pojazdu do VAT (art. 86a ust. 7 ustawy o VAT)
 * i rozliczenie prywatnego auta w firmie po stawkach za 1 km. Czyste funkcje, bez bazy.
 */

import { round2 } from '@/lib/utils'

export const USAGE_KINDS = ['company', 'private'] as const
export type UsageKind = (typeof USAGE_KINDS)[number]
export const USAGE_LABEL: Record<UsageKind, string> = {
  company: 'Firmowe: ewidencja przebiegu do VAT (100% odliczenia)',
  private: 'Prywatne w firmie: zwrot kosztów za km',
}

export const RATE_CLASSES = ['car_gt900', 'car_le900', 'motorcycle', 'moped'] as const
export type RateClass = (typeof RATE_CLASSES)[number]
/** Stawki z rozporządzenia Ministra Infrastruktury z 22.12.2022 (Dz.U. 2023 poz. 5), od 17.01.2023. */
export const STATUTORY_RATE: Record<RateClass, number> = {
  car_gt900: 1.15,
  car_le900: 0.89,
  motorcycle: 0.69,
  moped: 0.42,
}
export const RATE_CLASS_LABEL: Record<RateClass, string> = {
  car_gt900: 'Samochód osobowy powyżej 900 cm³ (1,15 грн/km)',
  car_le900: 'Samochód osobowy do 900 cm³ (0,89 грн/km)',
  motorcycle: 'Motocykl (0,69 грн/km)',
  moped: 'Motorower (0,42 грн/km)',
}

export interface MileageVehicle {
  usage_kind?: UsageKind | null
  rate_class?: RateClass | null
  rate_per_km?: number | string | null
}

/** Stawka za km: własna (nie wyższa niż ustawowa) albo ustawowa. */
export function effectiveRate(v: MileageVehicle): number {
  const max = STATUTORY_RATE[(v.rate_class ?? 'car_gt900') as RateClass] ?? STATUTORY_RATE.car_gt900
  const own =
    v.rate_per_km === null || v.rate_per_km === undefined || v.rate_per_km === '' ? null : Number(v.rate_per_km)
  return own !== null && Number.isFinite(own) && own >= 0 ? Math.min(own, max) : max
}

export interface Trip {
  id: string
  vehicle_id: string
  trip_date: string
  route_from: string
  route_to: string
  purpose: string
  distance_km: number | string
  driver_name: string | null
  odometer_start: number | null
  odometer_end: number | null
  rate_per_km: number | string | null
  source?: 'manual' | 'whatsapp'
  created_at?: string
}

export interface SavedRoute {
  id: string
  route_from: string
  route_to: string
  purpose: string | null
  distance_km: number | string
}

export const isMonth = (m: unknown): m is string => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` }
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]
export const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const num = (v: unknown): number | null | undefined => {
  if (v === null || v === '' || v === undefined) return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : undefined
}

/** Czyszczenie przejazdu z formularza. Wymagane pola ewidencji: data, skąd, dokąd, cel, km. */
export function cleanTripInput(
  b: Record<string, unknown>,
  partial: boolean,
): { fields: Record<string, unknown>; error?: string } {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('trip_date')) {
    const d = b.trip_date
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))
      return { fields: out, error: 'Zła data przejazdu' }
    out.trip_date = d
  }
  const required: [string, string, number][] = [
    ['route_from', 'Wpisz, skąd był wyjazd', 200],
    ['route_to', 'Wpisz, dokąd był wyjazd', 200],
    ['purpose', 'Wpisz cel wyjazdu', 300],
  ]
  for (const [k, err, max] of required) {
    if (!has(k)) continue
    const t = text(b[k], max)
    if (!t) return { fields: out, error: err }
    out[k] = t
  }
  if (has('driver_name')) out.driver_name = text(b.driver_name, 100)
  for (const k of ['odometer_start', 'odometer_end'] as const) {
    if (!has(k)) continue
    const n = num(b[k])
    if (n === undefined || (n !== null && (n < 0 || n > 3_000_000))) return { fields: out, error: 'Zły stan licznika' }
    out[k] = n === null ? null : Math.round(n)
  }
  const os = out.odometer_start as number | null | undefined
  const oe = out.odometer_end as number | null | undefined
  if (typeof os === 'number' && typeof oe === 'number' && oe < os)
    return { fields: out, error: 'Licznik na końcu jest mniejszy niż na początku' }
  if (has('distance_km') || (typeof os === 'number' && typeof oe === 'number')) {
    let n = num(b.distance_km)
    if ((n === null || n === undefined) && typeof os === 'number' && typeof oe === 'number') n = oe - os
    if (n === undefined || n === null || n <= 0 || n > 10_000)
      return { fields: out, error: 'Wpisz liczbę przejechanych km' }
    out.distance_km = Math.round(n * 10) / 10
  }
  return { fields: out }
}

export function cleanRouteInput(b: Record<string, unknown>): { fields: Record<string, unknown>; error?: string } {
  const from = text(b.route_from, 200)
  const to = text(b.route_to, 200)
  const n = num(b.distance_km)
  if (!from || !to) return { fields: {}, error: 'Wpisz, skąd i dokąd' }
  if (n === undefined || n === null || n <= 0 || n > 10_000) return { fields: {}, error: 'Wpisz liczbę km' }
  return {
    fields: { route_from: from, route_to: to, purpose: text(b.purpose, 300), distance_km: Math.round(n * 10) / 10 },
  }
}

export const sortTrips = <T extends Pick<Trip, 'trip_date' | 'created_at'>>(trips: T[]) =>
  [...trips].sort(
    (a, b) =>
      a.trip_date.localeCompare(b.trip_date) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')),
  )

export interface MonthSummary {
  /** Przejazdy z numerem kolejnym wpisu (ciągłym od początku ewidencji) */
  rows: (Trip & { no: number; km: number; amount: number | null })[]
  totalKm: number
  amount: number | null
  odometerStart: number | null
  odometerEnd: number | null
  /** Przebieg z licznika (koniec − początek) */
  odometerKm: number | null
  /** Różnica: licznik − suma przejazdów (dodatnia = nieopisane km) */
  difference: number | null
}

/**
 * Podsumowanie miesiąca. `numberOffset` = liczba przejazdów auta przed tym miesiącem
 * (numer kolejny wpisu jest ciągły przez całą ewidencję).
 */
export function summarizeMonth(input: {
  trips: Trip[]
  numberOffset: number
  odometerStart: number | null
  odometerEnd: number | null
  vehicle: MileageVehicle
}): MonthSummary {
  const priv = input.vehicle.usage_kind === 'private'
  const fallbackRate = effectiveRate(input.vehicle)
  const rows = sortTrips(input.trips).map((t, i) => {
    const km = Number(t.distance_km) || 0
    const rate =
      t.rate_per_km !== null && t.rate_per_km !== undefined && t.rate_per_km !== ''
        ? Number(t.rate_per_km)
        : fallbackRate
    return { ...t, no: input.numberOffset + i + 1, km, amount: priv ? round2(km * rate) : null }
  })
  const totalKm = Math.round(rows.reduce((s, r) => s + r.km, 0) * 10) / 10
  const amount = priv ? round2(rows.reduce((s, r) => s + (r.amount ?? 0), 0)) : null
  const { odometerStart: a, odometerEnd: b } = input
  const odometerKm = a !== null && b !== null ? b - a : null
  return {
    rows,
    totalKm,
    amount,
    odometerStart: a,
    odometerEnd: b,
    odometerKm,
    difference: odometerKm !== null ? Math.round((odometerKm - totalKm) * 10) / 10 : null,
  }
}

/** Sugerowany licznik na początek miesiąca: koniec poprzedniego miesiąca, ostatni licznik z przejazdów albo z tankowań przed miesiącem. */
export function suggestOdometerStart(input: {
  previousEnd: number | null
  tripsBefore: Pick<Trip, 'odometer_end'>[]
  eventsBefore: { odometer: number | null }[]
  initialOdometer: number | null
}): number | null {
  if (input.previousEnd !== null) return input.previousEnd
  const vals = [...input.tripsBefore.map(t => t.odometer_end), ...input.eventsBefore.map(e => e.odometer)].filter(
    (n): n is number => typeof n === 'number',
  )
  if (vals.length) return Math.max(...vals)
  return input.initialOdometer ?? null
}

/** Sugerowany licznik na koniec: początek + suma przejazdów (gdy brak odczytu). */
export const suggestOdometerEnd = (start: number | null, totalKm: number) =>
  start === null ? null : Math.round(start + totalKm)
