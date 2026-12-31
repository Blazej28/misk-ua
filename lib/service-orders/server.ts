import { DEFAULT_VAT_RATE } from '@/lib/country'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { getCompanyModules } from '@/lib/modules/server'
import { openFirst } from '@/lib/modules/open-first'
import { companyContact } from '@/lib/modules/contact'
import { invoiceItem, type ModuleInvoice } from '@/lib/modules/invoice-source'
import { safeErrorText } from '@/lib/security/safe-error'
import { isDate, isUuid, num, str, todayLocal } from '@/lib/vehicle-history/core'
import { loadWarehouse } from '@/lib/warehouse/store'
import {
  approvalAmount,
  approvalState,
  CLIENT_STATUS_LABEL,
  isClosed,
  isLineVat,
  isStatus,
  orderNumber,
  orderTotals,
  publicLinkExpired,
  STATUSES,
  type ItemKind,
  type LineKind,
  type OrderStatus,
  type PriceMode,
} from './core'

/**
 * Zlecenia serwisowe – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API (albo z losowego tokenu linku klienta).
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

export const NEEDS_MIGRATION = 'Moduł „Zlecenia serwisowe” czeka na aktualizację bazy. Spróbuj ponownie za kilka minut.'

export interface OrderRow {
  id: string
  company_id: string
  number: string
  status: OrderStatus
  item_kind: ItemKind
  item_name: string
  item_serial: string | null
  mileage: number | null
  accessories: string | null
  problem: string | null
  diagnosis: string | null
  notes: string | null
  technician: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  customer_nip: string | null
  customer_address: string | null
  customer_postal_code: string | null
  customer_city: string | null
  received_on: string
  due_on: string | null
  closed_on: string | null
  warranty_until: string | null
  price_mode: PriceMode
  estimate: number | null
  approval: 'accepted' | 'rejected' | null
  approval_amount: number | null
  approval_at: string | null
  public_token: string
  invoice_id: string | null
  created_at: string
}

export interface LineRow {
  id: string
  order_id: string
  kind: LineKind
  name: string
  unit: string
  qty: number
  unit_price: number
  vat_rate: string
  item_id: string | null
  move_id: string | null
}

const ORDER_COLS =
  'id, company_id, number, status, item_kind, item_name, item_serial, mileage, accessories, problem, diagnosis, notes, technician, customer_name, customer_phone, customer_email, customer_nip, customer_address, customer_postal_code, customer_city, received_on, due_on, closed_on, warranty_until, price_mode, estimate, approval, approval_amount, approval_at, public_token, invoice_id, created_at'
const LINE_COLS = 'id, order_id, kind, name, unit, qty, unit_price, vat_rate, item_id, move_id'

const r4 = (n: number) => Math.round(n * 10_000) / 10_000
const orderRow = (r: unknown): OrderRow => {
  const o = r as OrderRow
  return {
    ...o,
    estimate: o.estimate == null ? null : Number(o.estimate),
    approval_amount: o.approval_amount == null ? null : Number(o.approval_amount),
  }
}
const lineRow = (r: unknown): LineRow => {
  const l = r as LineRow
  return { ...l, qty: Number(l.qty), unit_price: Number(l.unit_price) }
}

function orderFields(b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const text = (k: string, max: number) => {
    if (k in b) out[k] = str(b[k], max)
  }
  for (const k of ['item_serial', 'technician', 'customer_phone', 'customer_city']) text(k, 80)
  for (const k of ['customer_name', 'customer_email', 'customer_address']) text(k, 200)
  for (const k of ['accessories', 'problem', 'diagnosis', 'notes']) text(k, 4000)
  text('customer_postal_code', 12)
  if ('item_name' in b && str(b.item_name, 200)) out.item_name = str(b.item_name, 200)
  if (b.item_kind === 'vehicle' || b.item_kind === 'device') out.item_kind = b.item_kind
  if ('customer_nip' in b)
    out.customer_nip =
      String(b.customer_nip ?? '')
        .replace(/\D/g, '')
        .slice(0, 10) || null
  if ('mileage' in b) {
    const km = num(b.mileage)
    out.mileage = km !== null && km >= 0 && km <= 5_000_000 ? Math.round(km) : null
  }
  for (const k of ['due_on', 'warranty_until']) if (k in b) out[k] = isDate(b[k]) ? b[k] : null
  if (isDate(b.received_on)) out.received_on = b.received_on
  if (b.price_mode === 'net' || b.price_mode === 'gross') out.price_mode = b.price_mode
  if ('estimate' in b) {
    const e = num(b.estimate)
    out.estimate = e !== null && e >= 0 && e < 1e9 ? e : null
  }
  return out
}

export async function listOrders(
  companyId: string,
  onlyOpen = false,
): Promise<R<{ orders: (OrderRow & { gross: number })[] }>> {
  const query = () =>
    db()
      .from('service_orders')
      .select(ORDER_COLS)
      .eq('company_id', companyId)
      .order('received_on', { ascending: false })
      .order('created_at', { ascending: false })
  const linesOf = () => db().from('service_order_lines').select(LINE_COLS).eq('company_id', companyId)
  const open = STATUSES.filter(s => !isClosed(s))
  const orders = await (onlyOpen ? openFirst(query, open) : allRows(query()))
  if (orders.error) return { error: orders.error.message }
  const lines = await (onlyOpen
    ? rowsIn(
        orders.data.map(o => o.id as string),
        part => linesOf().in('order_id', part),
      )
    : allRows(linesOf()))
  if (lines.error) return { error: lines.error.message }
  const byOrder = new Map<string, LineRow[]>()
  for (const l of (lines.data ?? []).map(lineRow)) byOrder.set(l.order_id, [...(byOrder.get(l.order_id) ?? []), l])
  return {
    orders: (orders.data ?? [])
      .map(orderRow)
      .map(o => ({ ...o, gross: orderTotals(byOrder.get(o.id) ?? [], o.price_mode).gross })),
  }
}

export async function createOrder(companyId: string, b: Record<string, unknown>, userId: string): Promise<R<OrderRow>> {
  const fields = orderFields(b)
  if (!fields.item_name) return { error: 'Wpisz, co przyjmujesz do naprawy (auto albo sprzęt).' }
  const received = (fields.received_on as string | undefined) ?? todayLocal()
  const year = Number(received.slice(0, 4))
  // Dwie osoby przyjmujące naraz: numer zajęty w bazie = bierzemy następny
  for (let i = 0; i < 5; i++) {
    const { data: last, error: readError } = await db()
      .from('service_orders')
      .select('seq')
      .eq('company_id', companyId)
      .eq('year', year)
      .order('seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (readError) return { error: readError.message }
    const seq = Number(last?.seq ?? 0) + 1
    const { data, error } = await db()
      .from('service_orders')
      .insert({
        ...fields,
        company_id: companyId,
        received_on: received,
        year,
        seq,
        number: orderNumber(seq, year),
        public_token: crypto.randomBytes(16).toString('hex'),
        created_by: userId,
      })
      .select(ORDER_COLS)
      .single()
    if (!error) return orderRow(data)
    if (error.code !== '23505') return { error: error.message }
  }
  return { error: 'Nie udało się nadać numeru zlecenia. Spróbuj ponownie.' }
}

export async function getOrder(companyId: string, id: string): Promise<OrderRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('service_orders')
    .select(ORDER_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? orderRow(data) : null
}

async function orderLines(orderId: string): Promise<R<LineRow[]>> {
  const { data, error } = await db()
    .from('service_order_lines')
    .select(LINE_COLS)
    .eq('order_id', orderId)
    .order('created_at')
    .limit(500)
  return error ? { error: error.message } : (data ?? []).map(lineRow)
}

async function invoiceNumber(id: string | null): Promise<string | null> {
  if (!id) return null
  const { data } = await db().from('sales_invoices').select('number').eq('id', id).maybeSingle()
  return (data?.number as string | null) ?? null
}

/** Karta zlecenia: dane, części i robocizna, faktura, towary z magazynu do wyboru (gdy moduł Magazyn jest włączony). */
export async function orderDetails(companyId: string, id: string) {
  const order = await getOrder(companyId, id)
  if (!order) return null
  const [lines, modules, invoice_number, company] = await Promise.all([
    orderLines(id),
    getCompanyModules(companyId),
    invoiceNumber(order.invoice_id),
    companyContact(companyId),
  ])
  if ('error' in lines) return lines
  const stock = modules.warehouse
    ? (await loadWarehouse(companyId).catch(() => []))
        .filter(i => !i.hidden)
        .map(i => ({ id: i.id, name: i.name, unit: i.unit, stock: i.stock }))
    : []
  return {
    order,
    lines,
    stock,
    invoice_number,
    company,
  }
}

export async function updateOrder(companyId: string, id: string, b: Record<string, unknown>): Promise<R<OrderRow>> {
  const order = await getOrder(companyId, id)
  if (!order) return { error: 'Nie znaleziono zlecenia.' }
  const patch = orderFields(b)
  if (isStatus(b.status) && b.status !== order.status) {
    if (b.status === 'cancelled') {
      if (order.invoice_id) return { error: 'Zlecenie ma fakturę, więc nie można go anulować.' }
      const lines = await orderLines(id)
      if ('error' in lines) return lines
      if (lines.some(l => l.move_id))
        return { error: 'Najpierw usuń ze zlecenia części pobrane z magazynu, żeby wróciły na stan.' }
    }
    patch.status = b.status
    patch.closed_on = isClosed(b.status) ? todayLocal() : null
  }
  // Nowe pytanie o zgodę: poprzednia odpowiedź klienta przestaje obowiązywać
  if (patch.status === 'waiting_approval')
    Object.assign(patch, { approval: null, approval_amount: null, approval_at: null })
  if (!Object.keys(patch).length) return order
  let q = db()
    .from('service_orders')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
  // Faktura wystawiona w chwili anulowania wygrywa: zlecenie zostaje
  if (patch.status === 'cancelled') q = q.is('invoice_id', null)
  const { data, error } = await q.select(ORDER_COLS).maybeSingle()
  if (error) return { error: error.message }
  return data ? orderRow(data) : { error: 'Ktoś właśnie zmienił to zlecenie. Odśwież stronę.' }
}

export async function deleteOrder(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const order = await getOrder(companyId, id)
  if (!order) return { error: 'Nie znaleziono zlecenia.' }
  if (order.invoice_id) return { error: 'Zlecenie ma fakturę, więc nie można go usunąć.' }
  const lines = await orderLines(id)
  if ('error' in lines) return lines
  if (lines.some(l => l.move_id))
    return { error: 'Najpierw usuń ze zlecenia części pobrane z magazynu, żeby wróciły na stan.' }
  // Warunek także w zapisie: faktura mogła powstać między sprawdzeniem a usunięciem
  const { data, error } = await db()
    .from('service_orders')
    .delete()
    .eq('company_id', companyId)
    .eq('id', id)
    .is('invoice_id', null)
    .select('id')
  if (error) return { error: error.message }
  if (!data.length) return { error: 'Ktoś właśnie zmienił to zlecenie. Odśwież stronę.' }
  // Część dodana w chwili usuwania: pozycja znika razem ze zleceniem, więc jej wydanie z magazynu też musi zniknąć
  const { error: e } = await db()
    .from('warehouse_moves')
    .delete()
    .eq('company_id', companyId)
    .eq('kind', 'out')
    .eq('target', moveTarget(order))
    .eq('note', order.item_name.slice(0, 500))
    .gte('created_at', new Date(Date.now() - 60_000).toISOString())
  if (e) console.error('[zlecenia] zwrot części po usunięciu zlecenia:', e.message)
  return { ok: true }
}

const moveTarget = (order: Pick<OrderRow, 'number'>) => `Zlecenie ${order.number}`

/* ---------- części i robocizna ---------- */

const LOCKED = 'Zlecenie ma już fakturę. Zmiany w pozycjach zrób na fakturze.'

export async function addLine(
  companyId: string,
  orderId: string,
  b: Record<string, unknown>,
  userId: string,
): Promise<R<LineRow>> {
  const order = await getOrder(companyId, orderId)
  if (!order) return { error: 'Nie znaleziono zlecenia.' }
  if (order.invoice_id) return { error: LOCKED }
  if (order.status === 'cancelled') return { error: 'Zlecenie jest anulowane.' }
  const kind: LineKind = b.kind === 'part' ? 'part' : 'labor'
  const qty = r4(num(b.qty) ?? 1)
  const price = num(b.unit_price) ?? 0
  if (!(qty > 0) || qty > 1e6) return { error: 'Podaj ilość większą od zera.' }
  if (price < 0 || price > 1e8) return { error: 'Cena nie może być ujemna.' }
  let name = str(b.name, 300)
  let unit = str(b.unit, 20) ?? (kind === 'labor' ? 'godz.' : 'szt.')
  let itemId: string | null = null
  if (kind === 'part' && isUuid(b.item_id)) {
    if (!(await getCompanyModules(companyId)).warehouse) return { error: 'Magazyn jest wyłączony w tej firmie.' }
    const { data: it } = await db()
      .from('warehouse_items')
      .select('id, name, unit')
      .eq('company_id', companyId)
      .eq('id', b.item_id)
      .maybeSingle()
    if (!it) return { error: 'Nie znaleziono pozycji magazynu.' }
    itemId = it.id as string
    name = it.name as string
    unit = it.unit as string
  }
  if (!name) return { error: 'Wpisz nazwę części albo pracy.' }
  let moveId: string | null = null
  if (itemId) {
    const { data: mv, error } = await db()
      .from('warehouse_moves')
      .insert({
        company_id: companyId,
        item_id: itemId,
        kind: 'out',
        qty,
        move_date: todayLocal(),
        target: moveTarget(order),
        note: order.item_name.slice(0, 500),
        created_by: userId,
      })
      .select('id')
      .single()
    if (error) return { error: error.message }
    moveId = mv.id as string
  }
  const { data, error } = await db()
    .from('service_order_lines')
    .insert({
      company_id: companyId,
      order_id: orderId,
      kind,
      name,
      unit,
      qty,
      unit_price: price,
      vat_rate: isLineVat(b.vat_rate) ? b.vat_rate : DEFAULT_VAT_RATE,
      item_id: itemId,
      move_id: moveId,
    })
    .select(LINE_COLS)
    .single()
  if (error) {
    // Bez pozycji na zleceniu wydanie z magazynu nie może zostać
    if (moveId) await db().from('warehouse_moves').delete().eq('company_id', companyId).eq('id', moveId)
    return { error: error.message }
  }
  return lineRow(data)
}

async function getLine(companyId: string, id: string): Promise<{ line: LineRow; order: OrderRow } | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('service_order_lines')
    .select(LINE_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  const line = data ? lineRow(data) : null
  const order = line ? await getOrder(companyId, line.order_id) : null
  return line && order ? { line, order } : null
}

export async function updateLine(companyId: string, id: string, b: Record<string, unknown>): Promise<R<LineRow>> {
  const f = await getLine(companyId, id)
  if (!f) return { error: 'Nie znaleziono pozycji.' }
  if (f.order.invoice_id) return { error: LOCKED }
  const patch: Record<string, unknown> = {}
  if ('qty' in b) {
    const qty = r4(num(b.qty) ?? 0)
    if (!(qty > 0) || qty > 1e6) return { error: 'Podaj ilość większą od zera.' }
    patch.qty = qty
  }
  if ('unit_price' in b) {
    const price = num(b.unit_price)
    if (price === null || price < 0 || price > 1e8) return { error: 'Cena nie może być ujemna.' }
    patch.unit_price = price
  }
  if (isLineVat(b.vat_rate)) patch.vat_rate = b.vat_rate
  if (!Object.keys(patch).length) return f.line
  const { data, error } = await db()
    .from('service_order_lines')
    .update(patch)
    .eq('company_id', companyId)
    .eq('id', id)
    .select(LINE_COLS)
    .single()
  if (error) return { error: error.message }
  let line = lineRow(data)
  // Dwie osoby zmieniają ilość naraz: wydanie z magazynu przepisujemy ze zlecenia, aż obie liczby są równe
  for (let i = 0; patch.qty !== undefined && f.line.move_id && i < 5; i++) {
    const { error: e } = await db()
      .from('warehouse_moves')
      .update({ qty: line.qty })
      .eq('company_id', companyId)
      .eq('id', f.line.move_id)
    if (e) return { error: e.message }
    const now = await getLine(companyId, id)
    if (!now || now.line.qty === line.qty) break
    line = now.line
  }
  return line
}

/** Usunięcie pozycji; część pobrana z magazynu wraca na stan. */
export async function deleteLine(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const f = await getLine(companyId, id)
  if (!f) return { error: 'Nie znaleziono pozycji.' }
  if (f.order.invoice_id) return { error: LOCKED }
  if (f.line.move_id) {
    const { error } = await db().from('warehouse_moves').delete().eq('company_id', companyId).eq('id', f.line.move_id)
    if (error) return { error: error.message }
  }
  const { error } = await db().from('service_order_lines').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- faktura ze zlecenia ---------- */

export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<ModuleInvoice>> {
  const order = ids.length === 1 ? await getOrder(companyId, ids[0]) : null
  if (!order) return { error: 'Nie znaleziono zlecenia.' }
  if (order.status === 'cancelled') return { error: 'Zlecenie jest anulowane.' }
  const lines = await orderLines(order.id)
  if ('error' in lines) return lines
  return {
    ids: order.invoice_id ? [] : [order.id],
    calc_from: order.price_mode,
    buyer: {
      name: order.customer_name ?? '',
      nip: order.customer_nip ?? '',
      address: order.customer_address ?? '',
      postal_code: order.customer_postal_code ?? '',
      city: order.customer_city ?? '',
      email: order.customer_email ?? '',
    },
    items: lines.map(l => invoiceItem(l.name, l.unit, l.qty, l.unit_price, l.vat_rate)),
    notes: `Zlecenie ${order.number}: ${[order.item_name, order.item_serial].filter(Boolean).join(', ')}`,
    already_invoiced: order.invoice_id ? 1 : 0,
  }
}

export async function linkInvoice(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  const { error } = await db()
    .from('service_orders')
    .update({ invoice_id: invoiceId })
    .eq('company_id', companyId)
    .in('id', ids)
    .neq('status', 'cancelled')
    .is('invoice_id', null)
  if (error) throw new Error(error.message)
}

/**
 * Części wydane z magazynu już na zleceniu: faktura za to zlecenie nie może zdjąć ich ze stanu drugi raz
 * (lib/warehouse/sales-out.ts). Zwraca faktura → nazwy części.
 */
export async function issuedPartNames(companyId: string, invoiceIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  for (let i = 0; i < invoiceIds.length; i += 200) {
    const { data: orders, error } = await db()
      .from('service_orders')
      .select('id, invoice_id')
      .eq('company_id', companyId)
      .in('invoice_id', invoiceIds.slice(i, i + 200))
    if (error) {
      if (isMissingTable(error.message)) return out
      throw new Error(error.message)
    }
    const byId = new Map((orders ?? []).map(o => [o.id as string, o.invoice_id as string]))
    if (!byId.size) continue
    const { data: lines, error: linesError } = await allRows(
      db()
        .from('service_order_lines')
        .select('order_id, name')
        .in('order_id', [...byId.keys()])
        .not('move_id', 'is', null),
    )
    if (linesError) throw new Error(linesError.message)
    for (const l of lines ?? []) {
      const inv = byId.get(l.order_id as string)!
      out.set(inv, (out.get(inv) ?? new Set<string>()).add(l.name as string))
    }
  }
  return out
}

export const isMissingTable = (m: string) =>
  /service_order(s|_lines).*(does not exist|schema cache)|Could not find the table/i.test(m)

/* ---------- link statusu dla klienta ---------- */

export interface PublicOrder {
  company: string
  phone: string | null
  number: string
  item: string
  status: OrderStatus
  status_label: string
  received_on: string
  due_on: string | null
  warranty_until: string | null
  diagnosis: string | null
  /** Kwota brutto do zatwierdzenia – tylko gdy firma czeka na zgodę */
  amount: number | null
  approval: 'none' | 'accepted' | 'rejected'
}

async function byToken(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null
  const { data } = await db().from('service_orders').select(ORDER_COLS).eq('public_token', token).maybeSingle()
  const order = data ? orderRow(data) : null
  if (!order || publicLinkExpired(order.closed_on, todayLocal())) return null
  if (!(await getCompanyModules(order.company_id)).service_orders) return null
  const lines = await orderLines(order.id)
  return 'error' in lines ? null : { order, amount: approvalAmount(order, lines) }
}

/** Widok klienta: bez jego danych osobowych, notatek firmy i cen poszczególnych pozycji. */
export async function publicOrder(token: string): Promise<PublicOrder | null> {
  const f = await byToken(token)
  if (!f) return null
  const { order: o, amount } = f
  const company = await companyContact(o.company_id)
  const state = approvalState(o, amount)
  const asks = o.status === 'waiting_approval'
  return {
    company: company.name,
    phone: company.phone,
    number: o.number,
    item: o.item_name,
    status: o.status,
    status_label:
      asks && state !== 'none' && state !== 'outdated' ? 'Odpowiedź zapisana' : CLIENT_STATUS_LABEL[o.status],
    received_on: o.received_on,
    due_on: o.due_on,
    warranty_until: o.warranty_until,
    diagnosis: asks ? o.diagnosis : null,
    amount: asks && amount > 0 ? amount : null,
    approval: state === 'outdated' ? 'none' : state,
  }
}

const ANSWER_SAVED = 'Odpowiedź jest już zapisana. Aby ją zmienić, zadzwoń do firmy.'

/** Decyzja klienta z linku. Kwota musi być ta sama, którą klient widział. */
export async function publicDecision(token: string, b: Record<string, unknown>): Promise<R<{ ok: true }>> {
  const f = await byToken(token)
  if (!f) return { error: 'Link nie istnieje albo wygasł.' }
  if (b.decision !== 'accepted' && b.decision !== 'rejected') return { error: 'Wybierz odpowiedź.' }
  if (f.order.status !== 'waiting_approval' || !(f.amount > 0)) return { error: 'Firma nie czeka już na tę zgodę.' }
  if (f.order.approval && approvalState(f.order, f.amount) !== 'outdated') return { error: ANSWER_SAVED }
  if (Math.abs((num(b.amount) ?? -1) - f.amount) >= 0.005)
    return { error: 'Kwota zmieniła się w międzyczasie. Odśwież stronę i sprawdź ją jeszcze raz.' }
  // Zgoda i odmowa wysłane naraz: liczy się pierwsza – zapis tylko, gdy odpowiedź jest taka, jak przy odczycie (SEC-29)
  const save = db()
    .from('service_orders')
    .update({ approval: b.decision, approval_amount: f.amount, approval_at: new Date().toISOString() })
    .eq('id', f.order.id)
    .eq('status', 'waiting_approval')
  const { data, error } = await (
    f.order.approval_at ? save.eq('approval_at', f.order.approval_at) : save.is('approval', null)
  ).select('id')
  if (error) return { error: safeErrorText(error.message) }
  return data?.length ? { ok: true } : { error: ANSWER_SAVED }
}
