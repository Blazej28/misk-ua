/**
 * Moduły dla firm produkcyjnych (wspólne dla serwera i ekranów):
 * Karty produktów, Zamówienia zakupu, Niezgodności i reklamacje.
 */

export const UNIT_STATUSES = [
  { key: 'in_production', label: 'W produkcji' },
  { key: 'quality_check', label: 'Kontrola jakości' },
  { key: 'ready', label: 'Gotowy do wydania' },
  { key: 'shipped', label: 'Wydany klientowi' },
  { key: 'in_service', label: 'W serwisie' },
  { key: 'scrapped', label: 'Wycofany' },
] as const
export type UnitStatus = (typeof UNIT_STATUSES)[number]['key']
export const unitStatusLabel = (k: string) => UNIT_STATUSES.find(s => s.key === k)?.label ?? k

export interface UnitMaterial {
  id?: string
  name: string
  batch_number: string | null
  certificate: string | null
  supplier_name: string | null
  quantity: string | null
  purchase_invoice_id: string | null
}
export interface UnitStep {
  id?: string
  kind: 'step' | 'check'
  name: string
  person: string | null
  done_on: string | null
  result: 'ok' | 'not_ok' | null
  document_ref: string | null
  notes: string | null
}
export interface UnitParam {
  name: string
  value: string
}
export interface ProductUnit {
  id: string
  serial_number: string
  product_name: string
  product_id: string | null
  project_id: string | null
  order_ref: string | null
  buyer_name: string | null
  status: UnitStatus
  produced_at: string | null
  shipped_at: string | null
  warranty_months: number | null
  parameters: UnitParam[]
  notes: string | null
  created_at: string
  updated_at?: string
  projects?: { name: string } | null
}

/** Koniec gwarancji (data wydania + miesiące gwarancji). */
export function warrantyUntil(u: Pick<ProductUnit, 'shipped_at' | 'produced_at' | 'warranty_months'>): string | null {
  const start = u.shipped_at || u.produced_at
  if (!start || !u.warranty_months) return null
  const d = new Date(start + 'T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + u.warranty_months)
  return d.toISOString().slice(0, 10)
}

/** Etapy i kontrole proponowane w nowej karcie (firma zmienia je dowolnie). */
export const DEFAULT_STEPS: Pick<UnitStep, 'kind' | 'name'>[] = [
  { kind: 'step', name: 'Przygotowanie materiału (cięcie, gięcie)' },
  { kind: 'step', name: 'Montaż i łączenie' },
  { kind: 'check', name: 'Kontrola wizualna i wymiarowa' },
  { kind: 'check', name: 'Próba szczelności / test funkcjonalny' },
  { kind: 'step', name: 'Malowanie / wykończenie' },
  { kind: 'step', name: 'Montaż osprzętu' },
  { kind: 'check', name: 'Kontrola końcowa i oznakowanie' },
]

// Zamówienia zakupu
export const PO_STATUSES = [
  { key: 'draft', label: 'Szkic' },
  { key: 'to_approve', label: 'Do zatwierdzenia' },
  { key: 'approved', label: 'Zatwierdzone' },
  { key: 'rejected', label: 'Odrzucone' },
  { key: 'ordered', label: 'Wysłane do dostawcy' },
  { key: 'delivered', label: 'Dostarczone' },
  { key: 'closed', label: 'Rozliczone' },
  { key: 'cancelled', label: 'Anulowane' },
] as const
export type PoStatus = (typeof PO_STATUSES)[number]['key']
export const poStatusLabel = (k: string) => PO_STATUSES.find(s => s.key === k)?.label ?? k

export interface PoLine {
  name: string
  qty: number
  unit: string
  price: number
}
export const poNet = (lines: PoLine[]) =>
  Math.round(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.price) || 0), 0) * 100) / 100

/** Kto zatwierdza: każda osoba z dostępem do modułu, Administrator albo tylko Właściciel. */
export type Approver = 'any' | 'admin' | 'owner'
export const APPROVERS: { key: Approver; label: string }[] = [
  { key: 'any', label: 'Każda osoba z pełnym dostępem do zamówień' },
  { key: 'admin', label: 'Administrator albo Właściciel' },
  { key: 'owner', label: 'Tylko Właściciel' },
]
export interface ApprovalLevel {
  up_to: number | null
  who: Approver
}
export const DEFAULT_LEVELS: ApprovalLevel[] = [
  { up_to: 5000, who: 'any' },
  { up_to: 50000, who: 'admin' },
  { up_to: null, who: 'owner' },
]

/** Próg, który obejmuje kwotę netto zamówienia (progi rosnąco, ostatni bez limitu). */
export function levelFor(levels: ApprovalLevel[], net: number): ApprovalLevel {
  const sorted = [...(levels.length ? levels : DEFAULT_LEVELS)].sort(
    (a, b) => (a.up_to ?? Infinity) - (b.up_to ?? Infinity),
  )
  return sorted.find(l => l.up_to === null || net <= l.up_to) ?? { up_to: null, who: 'owner' }
}

export function approverLabel(who: Approver) {
  return who === 'owner' ? 'Właściciel' : who === 'admin' ? 'Administrator lub Właściciel' : 'osoba z pełnym dostępem'
}

/** Czy osoba o tej roli może zatwierdzić zamówienie na tym progu. */
export function canApprove(role: string | null, who: Approver, isSuperAdmin = false): boolean {
  if (isSuperAdmin || role === 'company_owner') return true
  if (who === 'owner') return false
  if (who === 'admin') return role === 'company_admin'
  return true
}

/** Porównanie kwot zamówienia i faktury (tolerancja 1% albo 1 zł). */
export function amountsMatch(a: number, b: number) {
  return Math.abs(a - b) <= Math.max(1, Math.abs(a) * 0.01)
}

// Niezgodności i reklamacje
export const NC_KINDS = [
  { key: 'internal', label: 'Wewnętrzna (produkcja)' },
  { key: 'supplier', label: 'Reklamacja do dostawcy' },
  { key: 'customer', label: 'Reklamacja klienta' },
  { key: 'transport', label: 'Szkoda w transporcie' },
] as const
export const NC_STATUSES = [
  { key: 'open', label: 'Nowa' },
  { key: 'in_progress', label: 'W trakcie' },
  { key: 'to_verify', label: 'Do sprawdzenia skuteczności' },
  { key: 'closed', label: 'Zamknięta' },
] as const
export const NC_SEVERITY = [
  { key: 'low', label: 'Niska' },
  { key: 'medium', label: 'Średnia' },
  { key: 'high', label: 'Wysoka' },
] as const
export const ncKindLabel = (k: string) => NC_KINDS.find(s => s.key === k)?.label ?? k
export const ncStatusLabel = (k: string) => NC_STATUSES.find(s => s.key === k)?.label ?? k
export const ncSeverityLabel = (k: string) => NC_SEVERITY.find(s => s.key === k)?.label ?? k

export interface NcPhoto {
  path: string
  name: string
}
