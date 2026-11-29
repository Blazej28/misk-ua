import { FUEL_TYPES, EVENT_KINDS, normalizeRegistration, formatRegistration } from './core'

/** Czyszczenie danych auta / zdarzenia z formularza. */

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const date = (v: unknown): string | null | undefined => {
  if (v === null || v === '' || v === undefined) return null
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined
}
const int = (v: unknown, min: number, max: number): number | null | undefined => {
  if (v === null || v === '' || v === undefined) return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : undefined
}
const dec = (v: unknown, min: number, max: number): number | null | undefined => {
  if (v === null || v === '' || v === undefined) return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : undefined
}

export function cleanVehicleInput(b: Record<string, unknown>, partial: boolean): { fields: Record<string, unknown>; error?: string } {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('registration')) {
    const reg = normalizeRegistration(String(b.registration ?? ''))
    if (reg.length < 4 || reg.length > 10) return { fields: out, error: 'Wpisz numer rejestracyjny (np. WX 12345)' }
    out.registration = formatRegistration(reg)
  }
  for (const k of ['make', 'model', 'vin', 'driver_name'] as const) if (has(k)) out[k] = text(b[k], k === 'vin' ? 17 : 100)
  if (has('notes')) out.notes = text(b.notes, 2000)
  if (has('fuel_type')) {
    const f = String(b.fuel_type ?? 'diesel')
    if (!(FUEL_TYPES as readonly string[]).includes(f)) return { fields: out, error: 'Zły rodzaj paliwa' }
    out.fuel_type = f
  }
  const ints: [string, number, number, string, boolean][] = [
    ['production_year', 1950, 2100, 'Zły rok produkcji', false],
    ['initial_odometer', 0, 3_000_000, 'Zły przebieg', true],
    ['oil_interval_km', 1000, 100_000, 'Interwał oleju: 1000–100000 km', true],
    ['oil_interval_months', 1, 60, 'Interwał oleju: 1–60 miesięcy', true],
    ['last_oil_change_km', 0, 3_000_000, 'Zły przebieg ostatniej wymiany oleju', false],
  ]
  for (const [k, min, max, err, required] of ints) {
    if (!has(k)) continue
    const v = int(b[k], min, max)
    if (v === undefined) return { fields: out, error: err }
    if (v === null && required) {
      if (!partial) continue // domyślna wartość z bazy
      return { fields: out, error: err }
    }
    out[k] = v
  }
  for (const k of ['inspection_due_date', 'last_oil_change_date'] as const) {
    if (!has(k)) continue
    const v = date(b[k])
    if (v === undefined) return { fields: out, error: 'Zła data' }
    out[k] = v
  }
  if ('reminders_enabled' in b) out.reminders_enabled = b.reminders_enabled !== false
  return { fields: out }
}

export function cleanEventInput(b: Record<string, unknown>, partial: boolean): { fields: Record<string, unknown>; error?: string } {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('kind')) {
    const k = String(b.kind ?? 'fuel')
    if (!(EVENT_KINDS as readonly string[]).includes(k)) return { fields: out, error: 'Zły rodzaj wpisu' }
    out.kind = k
  }
  if (has('event_date')) {
    const d = date(b.event_date)
    if (d === undefined) return { fields: out, error: 'Zła data' }
    out.event_date = d ?? new Date().toISOString().slice(0, 10)
  }
  if (has('odometer')) {
    const v = int(b.odometer, 0, 3_000_000)
    if (v === undefined) return { fields: out, error: 'Zły przebieg' }
    out.odometer = v
  }
  if (has('liters')) {
    const v = dec(b.liters, 0, 2000)
    if (v === undefined) return { fields: out, error: 'Zła ilość litrów' }
    out.liters = v
  }
  if (has('amount')) {
    const v = dec(b.amount, -1_000_000, 1_000_000)
    if (v === undefined) return { fields: out, error: 'Zła kwota' }
    out.amount = v
  }
  if ('full_tank' in b) out.full_tank = b.full_tank !== false
  if (has('station')) out.station = text(b.station, 200)
  if (has('notes')) out.notes = text(b.notes, 2000)
  if ('status' in b) {
    if (b.status !== 'draft' && b.status !== 'done') return { fields: out, error: 'Zły status' }
    out.status = b.status
  }
  return { fields: out }
}

/** Czyszczenie umowy leasingu z formularza (moduł Pojazdy → Leasing). */
export function cleanLeaseInput(b: Record<string, unknown>, partial: boolean): { fields: Record<string, unknown>; error?: string } {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('lessor_name')) {
    const n = text(b.lessor_name, 200)
    if (!n) return { fields: out, error: 'Wpisz leasingodawcę (np. PKO Leasing)' }
    out.lessor_name = n
  }
  if (has('lessor_nip')) {
    const nip = String(b.lessor_nip ?? '').replace(/\D/g, '')
    if (nip && nip.length !== 10) return { fields: out, error: 'NIP leasingodawcy ma 10 cyfr' }
    out.lessor_nip = nip || null
  }
  if (has('contract_number')) out.contract_number = text(b.contract_number, 100)
  if (has('notes')) out.notes = text(b.notes, 2000)
  const enums: [string, readonly string[], string][] = [
    ['lease_type', ['operating', 'financial'], 'operating'],
    ['vat_deduction', ['100', '50'], '50'],
    ['car_category', ['passenger', 'truck'], 'passenger'],
    ['emission', ['electric', 'low', 'other'], 'other'],
  ]
  for (const [k, allowed, def] of enums) {
    if (!has(k)) continue
    const v = String(b[k] ?? def)
    if (!allowed.includes(v)) return { fields: out, error: 'Zła wartość pola' }
    out[k] = v
  }
  for (const k of ['start_date', 'end_date', 'bought_out_at'] as const) {
    if (!has(k)) continue
    const v = date(b[k])
    if (v === undefined) return { fields: out, error: 'Zła data' }
    out[k] = v
  }
  if (out.start_date && out.end_date && String(out.end_date) < String(out.start_date)) return { fields: out, error: 'Koniec umowy jest przed jej początkiem' }
  if (has('installments_count')) {
    const v = int(b.installments_count, 1, 240)
    if (v === undefined) return { fields: out, error: 'Liczba rat: 1–240' }
    out.installments_count = v
  }
  for (const k of ['installment_net', 'initial_payment_net', 'buyout_net', 'vehicle_value_net'] as const) {
    if (!has(k)) continue
    const v = dec(b[k], 0, 100_000_000)
    if (v === undefined) return { fields: out, error: 'Zła kwota' }
    out[k] = v
  }
  if ('document_id' in b) out.document_id = typeof b.document_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.document_id) ? b.document_id : null
  return { fields: out }
}
