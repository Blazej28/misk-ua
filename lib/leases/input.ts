import { TAX_ID_T, hasTaxIdLength } from '@/lib/country/ua/ids'
/** Czyszczenie umowy leasingu z formularza (moduł Leasingi). */

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const date = (v: unknown): string | null | undefined => {
  if (v === null || v === '' || v === undefined) return null
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined
}
const num = (v: unknown, min: number, max: number, round: (n: number) => number): number | null | undefined => {
  if (v === null || v === '' || v === undefined) return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? round(n) : undefined
}
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null)

export function cleanLeaseInput(
  b: Record<string, unknown>,
  partial: boolean,
): { fields: Record<string, unknown>; error?: string } {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('lessor_name')) {
    const n = text(b.lessor_name, 200)
    if (!n) return { fields: out, error: 'Wpisz leasingodawcę (np. PKO Leasing)' }
    out.lessor_name = n
  }
  if (has('lessor_nip')) {
    const nip = String(b.lessor_nip ?? '').replace(/\D/g, '')
    if (nip && !hasTaxIdLength(nip)) return { fields: out, error: TAX_ID_T.format }
    out.lessor_nip = nip || null
  }
  if (has('contract_number')) out.contract_number = text(b.contract_number, 100)
  if (has('subject_name')) out.subject_name = text(b.subject_name, 200)
  if (has('notes')) out.notes = text(b.notes, 2000)
  const enums: [string, readonly string[], string][] = [
    ['subject_kind', ['vehicle', 'machine', 'it', 'other'], 'vehicle'],
    ['lease_type', ['operating', 'financial'], 'operating'],
    ['vat_deduction', ['100', '50'], '100'],
  ]
  for (const [k, allowed, def] of enums) {
    if (!has(k)) continue
    const v = String(b[k] ?? def)
    if (!allowed.includes(v)) return { fields: out, error: 'Zła wartość pola' }
    out[k] = v
  }
  for (const [k, allowed] of [
    ['car_category', ['passenger', 'truck']],
    ['emission', ['electric', 'low', 'other']],
  ] as const) {
    if (!has(k)) continue
    const v = b[k] === null || b[k] === undefined || b[k] === '' ? null : String(b[k])
    if (v !== null && !(allowed as readonly string[]).includes(v)) return { fields: out, error: 'Zła wartość pola' }
    out[k] = v
  }
  // Pola auta mają sens tylko dla pojazdu
  if (out.subject_kind && out.subject_kind !== 'vehicle')
    Object.assign(out, { vehicle_id: null, car_category: null, emission: null })
  else if (out.subject_kind === 'vehicle') {
    if (!partial || 'car_category' in out) out.car_category = out.car_category ?? 'passenger'
    if (!partial || 'emission' in out) out.emission = out.emission ?? 'other'
  }
  if ('vehicle_id' in b && out.vehicle_id === undefined) out.vehicle_id = uuid(b.vehicle_id)
  if ('fixed_asset_id' in b) out.fixed_asset_id = uuid(b.fixed_asset_id)
  for (const k of ['start_date', 'end_date', 'bought_out_at'] as const) {
    if (!has(k)) continue
    const v = date(b[k])
    if (v === undefined) return { fields: out, error: 'Zła data' }
    out[k] = v
  }
  if (out.start_date && out.end_date && String(out.end_date) < String(out.start_date))
    return { fields: out, error: 'Koniec umowy jest przed jej początkiem' }
  if (has('installments_count')) {
    const v = num(b.installments_count, 1, 240, Math.round)
    if (v === undefined) return { fields: out, error: 'Liczba rat: 1–240' }
    out.installments_count = v
  }
  for (const k of ['installment_net', 'initial_payment_net', 'buyout_net', 'subject_value_net'] as const) {
    if (!has(k)) continue
    const v = num(b[k], 0, 100_000_000, n => Math.round(n * 100) / 100)
    if (v === undefined) return { fields: out, error: 'Zła kwota' }
    out[k] = v
  }
  if ('document_id' in b) out.document_id = uuid(b.document_id)
  return { fields: out }
}
