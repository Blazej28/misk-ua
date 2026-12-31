/**
 * Pojazdy: czyste funkcje (bez bazy) — numer rejestracyjny, spalanie, olej, przegląd, dopasowanie auta.
 */

import { round2 } from '@/lib/utils'

export const FUEL_TYPES = ['diesel', 'petrol', 'lpg', 'hybrid', 'electric', 'other'] as const
export type FuelType = (typeof FUEL_TYPES)[number]
export const FUEL_LABEL: Record<FuelType, string> = {
  diesel: 'Diesel',
  petrol: 'Benzyna',
  lpg: 'LPG',
  hybrid: 'Hybryda',
  electric: 'Elektryczny',
  other: 'Inne',
}

export const EVENT_KINDS = ['fuel', 'oil', 'inspection', 'service', 'tires', 'other'] as const
export type EventKind = (typeof EVENT_KINDS)[number]
export const EVENT_LABEL: Record<EventKind, string> = {
  fuel: 'Tankowanie',
  oil: 'Wymiana oleju',
  inspection: 'Przegląd',
  service: 'Serwis / naprawa',
  tires: 'Opony',
  other: 'Inny koszt',
}

export interface Vehicle {
  id: string
  company_id: string
  registration: string
  make: string | null
  model: string | null
  production_year: number | null
  vin: string | null
  fuel_type: FuelType
  initial_odometer: number
  inspection_due_date: string | null
  oil_interval_km: number
  oil_interval_months: number
  last_oil_change_km: number | null
  last_oil_change_date: string | null
  driver_name: string | null
  notes: string | null
  reminders_enabled: boolean
  inspection_reminder_month_sent_at?: string | null
  inspection_reminder_week_sent_at?: string | null
  oil_reminder_sent_at?: string | null
  archived_at: string | null
  created_at?: string
  /** Kilometrówka (101): firmowe = ewidencja przebiegu do VAT, prywatne = zwrot za km */
  usage_kind?: 'company' | 'private'
  rate_class?: 'car_gt900' | 'car_le900' | 'motorcycle' | 'moped'
  rate_per_km?: number | string | null
  vat26_date?: string | null
  /** Rodzaj auta do VAT (135): osobowy 50% (100% po VAT-26), ciężarowy / specjalny 100% */
  vat_class?: 'passenger' | 'truck'
}

export interface VehicleEvent {
  id: string
  company_id: string
  vehicle_id: string | null
  kind: EventKind
  status: 'draft' | 'done'
  event_date: string
  odometer: number | null
  liters: number | string | null
  amount: number | string | null
  currency: string
  full_tank: boolean
  station: string | null
  seller_nip: string | null
  invoice_number: string | null
  notes: string | null
  odometer_photo_url: string | null
  receipt_url: string | null
  receipt_name: string | null
  document_id: string | null
  ksef_invoice_id: string | null
  source: 'manual' | 'upload' | 'whatsapp'
  ai_note: string | null
  created_at: string
}

/** WX 12345 / wx-12345 / „WX12345” → „WX12345” (do porównań). */
export function normalizeRegistration(s: string | null | undefined): string {
  return (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Ładny zapis rejestracji: wyróżnik (2–3 litery) + spacja + reszta. */
export function formatRegistration(s: string): string {
  const n = normalizeRegistration(s)
  const m = /^([A-Z]{2,3})([0-9][A-Z0-9]*)$/.exec(n)
  return m ? `${m[1]} ${m[2]}` : n
}

/** Numery rejestracyjne znalezione w tekście (np. przedmiot polisy, uwagi na fakturze), które są w kartotece. */
export function findRegistrationInText<T extends { registration: string }>(
  text: string | null | undefined,
  vehicles: T[],
): T | null {
  const hay = normalizeRegistration(text)
  if (!hay) return null
  // Dłuższe numery najpierw, żeby „WX1234” nie dopasował się w „WX12345”
  const sorted = [...vehicles].sort(
    (a, b) => normalizeRegistration(b.registration).length - normalizeRegistration(a.registration).length,
  )
  for (const v of sorted) {
    const reg = normalizeRegistration(v.registration)
    if (reg.length >= 4 && hay.includes(reg)) return v
  }
  return null
}

const num = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/** Ostatni znany przebieg auta (z tankowań i serwisów, a bez nich przebieg startowy). */
export function lastOdometer(
  vehicle: Pick<Vehicle, 'initial_odometer' | 'last_oil_change_km'>,
  events: Pick<VehicleEvent, 'odometer' | 'status'>[],
): number {
  let max = Math.max(vehicle.initial_odometer ?? 0, vehicle.last_oil_change_km ?? 0)
  for (const e of events) if (e.status !== 'draft' && e.odometer !== null && e.odometer > max) max = e.odometer
  return max
}

export interface ConsumptionPoint {
  eventId: string
  date: string
  odometer: number
  distance: number
  liters: number
  /** l/100 km dla odcinka od poprzedniego tankowania do pełna */
  per100: number
}

/**
 * Spalanie metodą „do pełna”: odcinek liczymy między dwoma tankowaniami do pełna,
 * a litry to suma tankowań po pierwszym z nich (z częściowymi włącznie).
 * Tankowania bez przebiegu albo bez litrów pomijamy.
 */
export function consumption(
  events: Pick<VehicleEvent, 'id' | 'kind' | 'status' | 'event_date' | 'odometer' | 'liters' | 'full_tank'>[],
): {
  points: ConsumptionPoint[]
  average: number | null
  distance: number
  liters: number
} {
  const fills = events
    .filter(e => e.kind === 'fuel' && e.status !== 'draft' && e.odometer !== null && (num(e.liters) ?? 0) > 0)
    .sort((a, b) => a.odometer! - b.odometer! || a.event_date.localeCompare(b.event_date))
  const points: ConsumptionPoint[] = []
  let start: number | null = null
  let acc = 0
  for (const f of fills) {
    const l = num(f.liters)!
    if (start === null) {
      if (f.full_tank) start = f.odometer!
      continue
    }
    acc += l
    if (!f.full_tank) continue
    const distance = f.odometer! - start
    if (distance > 0 && distance < 5000) {
      points.push({
        eventId: f.id,
        date: f.event_date,
        odometer: f.odometer!,
        distance,
        liters: round2(acc),
        per100: round2((acc / distance) * 100),
      })
    }
    start = f.odometer!
    acc = 0
  }
  const distance = points.reduce((s, p) => s + p.distance, 0)
  const liters = round2(points.reduce((s, p) => s + p.liters, 0))
  return { points, average: distance > 0 ? round2((liters / distance) * 100) : null, distance, liters }
}

function addMonths(iso: string, months: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86_400_000)
}

export interface OilStatus {
  /** Przebieg, przy którym wypada wymiana (null, gdy nie znamy ostatniej wymiany) */
  dueKm: number | null
  kmLeft: number | null
  dueDate: string | null
  daysLeft: number | null
  /** ok | soon (≤1000 km albo ≤30 dni) | overdue | unknown */
  state: 'ok' | 'soon' | 'overdue' | 'unknown'
}

export const OIL_SOON_KM = 1000
export const OIL_SOON_DAYS = 30

export function oilStatus(
  v: Pick<Vehicle, 'last_oil_change_km' | 'last_oil_change_date' | 'oil_interval_km' | 'oil_interval_months'>,
  odometer: number,
  today: string,
): OilStatus {
  if (v.last_oil_change_km === null && !v.last_oil_change_date)
    return { dueKm: null, kmLeft: null, dueDate: null, daysLeft: null, state: 'unknown' }
  const dueKm = v.last_oil_change_km !== null ? v.last_oil_change_km + v.oil_interval_km : null
  const kmLeft = dueKm !== null ? dueKm - odometer : null
  const dueDate = v.last_oil_change_date ? addMonths(v.last_oil_change_date, v.oil_interval_months) : null
  const daysLeft = dueDate ? daysBetween(today, dueDate) : null
  let state: OilStatus['state'] = 'ok'
  if ((kmLeft !== null && kmLeft <= 0) || (daysLeft !== null && daysLeft <= 0)) state = 'overdue'
  else if ((kmLeft !== null && kmLeft <= OIL_SOON_KM) || (daysLeft !== null && daysLeft <= OIL_SOON_DAYS))
    state = 'soon'
  return { dueKm, kmLeft, dueDate, daysLeft, state }
}

/** Przegląd: ok | soon (≤30 dni) | overdue | unknown */
export function inspectionState(
  due: string | null,
  today: string,
): { state: 'ok' | 'soon' | 'overdue' | 'unknown'; daysLeft: number | null } {
  if (!due) return { state: 'unknown', daysLeft: null }
  const d = daysBetween(today, due)
  return { state: d < 0 ? 'overdue' : d <= 30 ? 'soon' : 'ok', daysLeft: d }
}

/**
 * Dopasowanie auta do tankowania:
 * 1) rejestracja odczytana ze zdjęcia/paragonu, 2) jedno auto w firmie,
 * 3) przebieg: auto, którego ostatni przebieg jest najbliżej poniżej odczytu (do 3000 km).
 * null = nie da się jednoznacznie, trzeba wybrać ręcznie.
 */
export function matchVehicle<T extends { id: string; registration: string; lastOdometer: number }>(
  vehicles: T[],
  hint: { registration?: string | null; odometer?: number | null; text?: string | null },
): { vehicle: T | null; how: 'registration' | 'only' | 'odometer' | null } {
  if (vehicles.length === 0) return { vehicle: null, how: null }
  const reg = normalizeRegistration(hint.registration)
  if (reg) {
    const hit = vehicles.find(v => normalizeRegistration(v.registration) === reg)
    if (hit) return { vehicle: hit, how: 'registration' }
  }
  const inText = findRegistrationInText(hint.text, vehicles)
  if (inText) return { vehicle: inText, how: 'registration' }
  if (vehicles.length === 1) return { vehicle: vehicles[0], how: 'only' }
  if (hint.odometer !== null && hint.odometer !== undefined) {
    const cands = vehicles
      .map(v => ({ v, diff: hint.odometer! - v.lastOdometer }))
      .filter(c => c.diff >= 0 && c.diff <= 3000)
      .sort((a, b) => a.diff - b.diff)
    if (cands.length === 1 || (cands.length > 1 && cands[1].diff - cands[0].diff > 1000))
      return { vehicle: cands[0].v, how: 'odometer' }
  }
  return { vehicle: null, how: null }
}

/** Słowa w wiadomości WhatsApp, które oznaczają tankowanie / licznik. */
export function looksLikeFuelMessage(body: string | null | undefined): boolean {
  const t = (body ?? '').toLowerCase()
  return /tankow|paliw|licznik|przebieg|stacj|orlen|diesel|benzyn|\blpg\b|\bon\b|\bpb ?95\b/.test(t)
}
