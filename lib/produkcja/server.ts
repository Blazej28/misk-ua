import { NextResponse } from 'next/server'
import { belongsToCompany, idsOfCompany } from '@/lib/db/belongs'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  DEFAULT_LEVELS,
  UNIT_STATUSES,
  PO_STATUSES,
  NC_KINDS,
  NC_STATUSES,
  NC_SEVERITY,
  poNet,
  type ApprovalLevel,
  type PoLine,
  type UnitMaterial,
  type UnitParam,
  type UnitStep,
} from './core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const MISSING_TABLE = 'Moduł czeka na aktualizację bazy danych. Spróbuj ponownie za kilka minut.'
export const isMissingTable = (m: string | undefined) =>
  !!m && /does not exist|could not find the table|schema cache/i.test(m)
export function dbError(message: string | undefined) {
  const miss = isMissingTable(message)
  return NextResponse.json(
    { error: miss ? MISSING_TABLE : safeErrorText(message || 'Błąd bazy danych') },
    { status: miss ? 503 : safeErrorStatus(message) },
  )
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))
export const text = (v: unknown, max = 500) => {
  const s = str(v).trim().slice(0, max)
  return s || null
}
export const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
export const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null)
export const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(typeof v === 'string' ? v.replace(',', '.').replace(/\s/g, '') : v)
  return Number.isFinite(n) ? n : null
}
const has = (b: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(b, k)

/** Projekt musi należeć do tej samej firmy (inaczej pole zostaje puste). */
export async function ownProject(companyId: string, projectId: string | null) {
  if (!projectId) return null
  const { data } = await createServiceRoleClient()
    .from('projects')
    .select('company_id')
    .eq('id', projectId)
    .maybeSingle()
  return data?.company_id === companyId ? projectId : null
}

/** Kolejny numer w roku: PREFIKS/n/rok. */
export async function nextNumber(
  table: 'purchase_orders' | 'nonconformities',
  companyId: string,
  prefix: string,
  year = new Date().getFullYear(),
) {
  const { data } = await createServiceRoleClient()
    .from(table)
    .select('number_seq')
    .eq('company_id', companyId)
    .eq('number_year', year)
    .order('number_seq', { ascending: false })
    .limit(1)
  const seq = ((data?.[0]?.number_seq as number | undefined) ?? 0) + 1
  return { number: `${prefix}/${seq}/${year}`, number_seq: seq, number_year: year }
}

// Karty produktów
export function cleanUnitInput(b: Record<string, unknown>, partial: boolean) {
  const f: Record<string, unknown> = {}
  if (!partial || has(b, 'serial_number')) {
    const s = text(b.serial_number, 80)
    if (!s) return { fields: f, error: 'Wpisz numer seryjny' }
    f.serial_number = s
  }
  if (!partial || has(b, 'product_name')) {
    const s = text(b.product_name, 200)
    if (!s) return { fields: f, error: 'Wpisz nazwę produktu' }
    f.product_name = s
  }
  if (has(b, 'product_id')) f.product_id = uuidOrNull(b.product_id)
  if (has(b, 'project_id')) f.project_id = uuidOrNull(b.project_id)
  for (const k of ['order_ref', 'buyer_name']) if (has(b, k)) f[k] = text(b[k], 200)
  if (has(b, 'notes')) f.notes = text(b.notes, 4000)
  if (has(b, 'status')) f.status = UNIT_STATUSES.some(s => s.key === b.status) ? b.status : 'in_production'
  for (const k of ['produced_at', 'shipped_at']) if (has(b, k)) f[k] = date(b[k])
  if (has(b, 'warranty_months')) {
    const n = num(b.warranty_months)
    f.warranty_months = n === null ? null : Math.max(0, Math.min(600, Math.round(n)))
  }
  if (has(b, 'parameters')) {
    const list = Array.isArray(b.parameters) ? b.parameters : []
    f.parameters = list
      .map(p => ({ name: text((p as UnitParam)?.name, 100), value: text((p as UnitParam)?.value, 200) }))
      .filter(p => p.name && p.value)
      .slice(0, 40)
  }
  return { fields: f }
}

export function cleanMaterials(v: unknown): Omit<UnitMaterial, 'id'>[] {
  if (!Array.isArray(v)) return []
  return v
    .map(m => {
      const r = (m ?? {}) as Record<string, unknown>
      return {
        name: text(r.name, 200) ?? '',
        batch_number: text(r.batch_number, 100),
        certificate: text(r.certificate, 200),
        supplier_name: text(r.supplier_name, 200),
        quantity: text(r.quantity, 60),
        purchase_invoice_id: uuidOrNull(r.purchase_invoice_id),
      }
    })
    .filter(m => m.name)
    .slice(0, 100)
}

export function cleanSteps(v: unknown): Omit<UnitStep, 'id'>[] {
  if (!Array.isArray(v)) return []
  return v
    .map(s => {
      const r = (s ?? {}) as Record<string, unknown>
      return {
        kind: r.kind === 'check' ? ('check' as const) : ('step' as const),
        name: text(r.name, 200) ?? '',
        person: text(r.person, 120),
        done_on: date(r.done_on),
        result: r.result === 'ok' ? ('ok' as const) : r.result === 'not_ok' ? ('not_ok' as const) : null,
        document_ref: text(r.document_ref, 200),
        notes: text(r.notes, 1000),
      }
    })
    .filter(s => s.name)
    .slice(0, 100)
}

/** Zastępuje materiały i etapy karty nowymi listami. */
export async function replaceUnitChildren(companyId: string, unitId: string, b: Record<string, unknown>) {
  const supabase = createServiceRoleClient()
  if (has(b, 'materials')) {
    await supabase.from('product_unit_materials').delete().eq('unit_id', unitId)
    const materials = cleanMaterials(b.materials)
    // Faktura zakupu materiału tylko z tej firmy (obca → puste pole,/D2)
    const ownInvoices = await idsOfCompany(
      'ksef_imported_invoices',
      materials.map(m => m.purchase_invoice_id),
      companyId,
    )
    const rows = materials.map((m, i) => ({
      ...m,
      purchase_invoice_id:
        m.purchase_invoice_id && ownInvoices.has(m.purchase_invoice_id) ? m.purchase_invoice_id : null,
      unit_id: unitId,
      company_id: companyId,
      sort_order: i,
    }))
    if (rows.length) {
      const { error } = await supabase.from('product_unit_materials').insert(rows)
      if (error) throw new Error(error.message)
    }
  }
  if (has(b, 'steps')) {
    await supabase.from('product_unit_steps').delete().eq('unit_id', unitId)
    const rows = cleanSteps(b.steps).map((s, i) => ({ ...s, unit_id: unitId, company_id: companyId, sort_order: i }))
    if (rows.length) {
      const { error } = await supabase.from('product_unit_steps').insert(rows)
      if (error) throw new Error(error.message)
    }
  }
}

// Zamówienia zakupu
export function cleanPoLines(v: unknown): PoLine[] {
  if (!Array.isArray(v)) return []
  return v
    .map(l => {
      const r = (l ?? {}) as Record<string, unknown>
      return {
        name: text(r.name, 200) ?? '',
        qty: num(r.qty) ?? 0,
        unit: text(r.unit, 20) ?? 'szt.',
        price: num(r.price) ?? 0,
      }
    })
    .filter(l => l.name)
    .slice(0, 200)
}

export function cleanPoInput(b: Record<string, unknown>, partial: boolean) {
  const f: Record<string, unknown> = {}
  if (!partial || has(b, 'supplier_name')) {
    const s = text(b.supplier_name, 200)
    if (!s) return { fields: f, error: 'Wpisz dostawcę' }
    f.supplier_name = s
  }
  if (has(b, 'supplier_nip')) f.supplier_nip = (str(b.supplier_nip).replace(/\D/g, '') || null) as string | null
  if (has(b, 'project_id')) f.project_id = uuidOrNull(b.project_id)
  for (const k of ['cost_center', 'delivery_note_number']) if (has(b, k)) f[k] = text(b[k], 100)
  for (const k of ['required_documents', 'notes']) if (has(b, k)) f[k] = text(b[k], 2000)
  if (has(b, 'needed_by')) f.needed_by = date(b.needed_by)
  if (has(b, 'currency')) f.currency = ['UAH', 'EUR', 'USD', 'GBP'].includes(str(b.currency)) ? b.currency : 'UAH'
  if (!partial || has(b, 'lines')) {
    const lines = cleanPoLines(b.lines)
    if (!lines.length) return { fields: f, error: 'Dodaj co najmniej jedną pozycję zamówienia' }
    f.lines = lines
    f.net_total = poNet(lines)
  }
  return { fields: f }
}
export const isPoStatus = (v: unknown) => PO_STATUSES.some(s => s.key === v)

export async function loadPoSettings(companyId: string): Promise<{ levels: ApprovalLevel[]; cost_centers: string[] }> {
  const { data } = await createServiceRoleClient()
    .from('purchase_order_settings')
    .select('levels, cost_centers')
    .eq('company_id', companyId)
    .maybeSingle()
  const levels = Array.isArray(data?.levels) && data!.levels.length ? (data!.levels as ApprovalLevel[]) : DEFAULT_LEVELS
  const cost_centers = Array.isArray(data?.cost_centers) ? (data!.cost_centers as string[]) : []
  return { levels, cost_centers }
}

export function cleanLevels(v: unknown): ApprovalLevel[] {
  if (!Array.isArray(v)) return DEFAULT_LEVELS
  const list = v
    .map(l => {
      const r = (l ?? {}) as Record<string, unknown>
      const who = r.who === 'owner' || r.who === 'admin' ? r.who : 'any'
      const up = num(r.up_to)
      return { up_to: up === null || up <= 0 ? null : Math.round(up * 100) / 100, who } as ApprovalLevel
    })
    .slice(0, 6)
  if (!list.length) return DEFAULT_LEVELS
  if (!list.some(l => l.up_to === null)) list.push({ up_to: null, who: 'owner' })
  return list.sort((a, b) => (a.up_to ?? Infinity) - (b.up_to ?? Infinity))
}

// Niezgodności
export function cleanNcInput(b: Record<string, unknown>, partial: boolean) {
  const f: Record<string, unknown> = {}
  if (!partial || has(b, 'title')) {
    const s = text(b.title, 200)
    if (!s) return { fields: f, error: 'Wpisz, czego dotyczy niezgodność' }
    f.title = s
  }
  if (has(b, 'kind')) f.kind = NC_KINDS.some(k => k.key === b.kind) ? b.kind : 'internal'
  if (has(b, 'status')) f.status = NC_STATUSES.some(k => k.key === b.status) ? b.status : 'open'
  if (has(b, 'severity')) f.severity = NC_SEVERITY.some(k => k.key === b.severity) ? b.severity : 'medium'
  for (const k of ['description', 'root_cause', 'correction', 'corrective_action'])
    if (has(b, k)) f[k] = text(b[k], 4000)
  for (const k of ['party_name', 'detected_by', 'responsible']) if (has(b, k)) f[k] = text(b[k], 200)
  for (const k of ['product_unit_id', 'project_id', 'purchase_order_id']) if (has(b, k)) f[k] = uuidOrNull(b[k])
  if (has(b, 'detected_on')) f.detected_on = date(b.detected_on) ?? todayInCountry()
  if (has(b, 'due_date')) f.due_date = date(b.due_date)
  if (has(b, 'cost')) f.cost = num(b.cost)
  if (f.status === 'closed') f.closed_at = todayInCountry()
  else if (has(b, 'status')) f.closed_at = null
  return { fields: f }
}

/** Rekord innej tabeli należy do tej firmy (do powiązań) – wspólna funkcja z lib/db/belongs.ts. */
export async function belongs(table: string, id: string | null, companyId: string) {
  return belongsToCompany(table, id, companyId)
}

export const NC_BUCKET = 'invoice-attachments'

/** Zdjęcia tylko z folderu tej firmy. */
export function cleanPhotos(v: unknown, companyId: string) {
  if (!Array.isArray(v)) return []
  const prefix = `niezgodnosci/${companyId}/`
  return v
    .map(p => ({
      path: String((p as { path?: unknown })?.path ?? ''),
      name: String((p as { name?: unknown })?.name ?? 'zdjęcie').slice(0, 120),
    }))
    .filter(p => p.path.startsWith(prefix) && !p.path.includes('..'))
    .slice(0, 20)
}
