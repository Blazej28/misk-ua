import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { getCompanyModules } from '@/lib/modules/server'
import { openFirst } from '@/lib/modules/open-first'
import { companyContact } from '@/lib/modules/contact'
import type { ModuleReminder } from '@/lib/modules/reminders'
import { createOrder, deleteOrder } from '@/lib/service-orders/server'
import { isDate, isUuid, num, str, todayLocal } from '@/lib/vehicle-history/core'
import {
  complaintNumber,
  deadlineText,
  defaultRespondBy,
  isBasis,
  isRemedy,
  isStatus,
  responseDeadline,
  STATUSES,
  type ComplaintBasis,
  type ComplaintStatus,
  type Remedy,
} from './core'

/**
 * Gwarancje i reklamacje – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

export interface ComplaintRow {
  id: string
  company_id: string
  number: string
  status: ComplaintStatus
  basis: ComplaintBasis
  product: string
  serial: string | null
  purchase_doc: string | null
  purchased_on: string | null
  guarantee_until: string | null
  description: string | null
  demand: Remedy | null
  resolution: Remedy | null
  amount: number | null
  decision_note: string | null
  notes: string | null
  supplier: string | null
  supplier_ref: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  customer_nip: string | null
  customer_address: string | null
  received_on: string
  respond_by: string | null
  answered_on: string | null
  closed_on: string | null
  invoice_id: string | null
  service_order_id: string | null
}

const COLS =
  'id, company_id, number, status, basis, product, serial, purchase_doc, purchased_on, guarantee_until, description, demand, resolution, amount, decision_note, notes, supplier, supplier_ref, customer_name, customer_phone, customer_email, customer_nip, customer_address, received_on, respond_by, answered_on, closed_on, invoice_id, service_order_id'

const row = (r: unknown): ComplaintRow => {
  const c = r as ComplaintRow
  return { ...c, amount: c.amount == null ? null : Number(c.amount) }
}

function fields(b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const text = (max: number, ...keys: string[]) => {
    for (const k of keys) if (k in b) out[k] = str(b[k], max)
  }
  text(80, 'serial', 'purchase_doc', 'supplier_ref', 'customer_phone')
  text(200, 'supplier', 'customer_name', 'customer_email', 'customer_address')
  text(4000, 'description', 'decision_note', 'notes')
  if (str(b.product, 200)) out.product = str(b.product, 200)
  if ('customer_nip' in b)
    out.customer_nip =
      String(b.customer_nip ?? '')
        .replace(/\D/g, '')
        .slice(0, 10) || null
  for (const k of ['purchased_on', 'guarantee_until', 'respond_by', 'answered_on'])
    if (k in b) out[k] = isDate(b[k]) ? b[k] : null
  if (isDate(b.received_on)) out.received_on = b.received_on
  if (isBasis(b.basis)) out.basis = b.basis
  for (const k of ['demand', 'resolution']) if (k in b) out[k] = isRemedy(b[k]) ? b[k] : null
  if ('amount' in b) {
    const n = num(b.amount)
    out.amount = n !== null && n >= 0 && n < 1e9 ? n : null
  }
  return out
}

/** Wystawiona w MiSK faktura o podanym numerze (dokument zakupu klienta). */
async function invoiceByNumber(companyId: string, number: unknown) {
  const n = str(number, 80)
  if (!n) return null
  const { data } = await db()
    .from('sales_invoices')
    .select(
      'id, number, issue_date, sale_date, buyer_name, buyer_nip, buyer_address, buyer_postal_code, buyer_city, buyer_email',
    )
    .eq('company_id', companyId)
    .eq('status', 'issued')
    .in('kind', ['VAT', 'UPR', 'ROZ'])
    .eq('number', n)
    .limit(1)
    .maybeSingle()
  return data
}

/** Podpowiedź z faktury sprzedaży: klient, data zakupu i pozycje do wyboru jako towar. */
export async function invoiceHint(companyId: string, number: string | null) {
  const f = await invoiceByNumber(companyId, number)
  if (!f) return { found: false as const }
  const { data: items } = await db()
    .from('sales_invoice_items')
    .select('name')
    .eq('invoice_id', f.id)
    .eq('is_before', false)
    .order('position')
    .limit(100)
  return {
    found: true as const,
    products: (items ?? []).map(i => i.name as string),
    fill: {
      purchased_on: ((f.sale_date ?? f.issue_date) as string) ?? '',
      customer_name: (f.buyer_name as string | null) ?? '',
      customer_nip: (f.buyer_nip as string | null) ?? '',
      customer_email: (f.buyer_email as string | null) ?? '',
      customer_address: [f.buyer_address, [f.buyer_postal_code, f.buyer_city].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(', '),
    },
  }
}

export async function listComplaints(companyId: string, onlyOpen = false): Promise<R<{ complaints: ComplaintRow[] }>> {
  const query = () =>
    db()
      .from('complaints')
      .select(COLS)
      .eq('company_id', companyId)
      .order('received_on', { ascending: false })
      .order('created_at', { ascending: false })
  const { data, error } = await (onlyOpen
    ? openFirst(
        query,
        STATUSES.filter(s => s !== 'closed'),
      )
    : allRows(query()))
  return error ? { error: error.message } : { complaints: (data ?? []).map(row) }
}

export async function createComplaint(
  companyId: string,
  b: Record<string, unknown>,
  userId: string,
): Promise<R<ComplaintRow>> {
  const f = fields(b)
  if (!f.product) return { error: 'Wpisz, jaki towar reklamuje klient.' }
  const received = (f.received_on as string | undefined) ?? todayLocal()
  const year = Number(received.slice(0, 4))
  const invoice = await invoiceByNumber(companyId, f.purchase_doc)
  for (let i = 0; i < 5; i++) {
    const { data: last, error: readError } = await db()
      .from('complaints')
      .select('seq')
      .eq('company_id', companyId)
      .eq('year', year)
      .order('seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (readError) return { error: readError.message }
    const seq = Number(last?.seq ?? 0) + 1
    const { data, error } = await db()
      .from('complaints')
      .insert({
        ...f,
        company_id: companyId,
        received_on: received,
        respond_by: f.respond_by ?? defaultRespondBy(received),
        year,
        seq,
        number: complaintNumber(seq, year),
        invoice_id: invoice?.id ?? null,
        created_by: userId,
      })
      .select(COLS)
      .single()
    if (!error) return row(data)
    // Numer zajęty przez drugą osobę zapisującą w tej samej chwili: bierzemy następny
    if (error.code !== '23505') return { error: error.message }
  }
  return { error: 'Nie udało się nadać numeru reklamacji. Spróbuj ponownie.' }
}

async function getComplaint(companyId: string, id: string): Promise<ComplaintRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db().from('complaints').select(COLS).eq('company_id', companyId).eq('id', id).maybeSingle()
  return data ? row(data) : null
}

export async function complaintDetails(companyId: string, id: string) {
  const complaint = await getComplaint(companyId, id)
  if (!complaint) return null
  const [modules, company, order] = await Promise.all([
    getCompanyModules(companyId),
    companyContact(companyId),
    complaint.service_order_id
      ? db().from('service_orders').select('number').eq('id', complaint.service_order_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  return {
    complaint,
    company,
    service_orders: !!modules.service_orders,
    service_order_number: (order.data?.number as string | undefined) ?? null,
  }
}

export async function updateComplaint(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
): Promise<R<ComplaintRow>> {
  const c = await getComplaint(companyId, id)
  if (!c) return { error: 'Nie znaleziono reklamacji.' }
  const patch = fields(b)
  // Nowa data otrzymania przesuwa termin, jeżeli nikt nie wpisał własnego
  if (patch.received_on && !('respond_by' in b) && c.respond_by === defaultRespondBy(c.received_on))
    patch.respond_by = defaultRespondBy(patch.received_on as string)
  if ('purchase_doc' in patch && patch.purchase_doc !== c.purchase_doc)
    patch.invoice_id = (await invoiceByNumber(companyId, patch.purchase_doc))?.id ?? null
  if (isStatus(b.status) && b.status !== c.status) {
    patch.status = b.status
    patch.closed_on = b.status === 'closed' ? todayLocal() : null
  }
  if (!Object.keys(patch).length) return c
  const { data, error } = await db()
    .from('complaints')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
    .select(COLS)
    .single()
  return error ? { error: error.message } : row(data)
}

export async function deleteComplaint(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('complaints').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/** Naprawa reklamowanego towaru w module „Zlecenia serwisowe” (karta z danymi klienta i opisem wady). */
export async function openServiceOrder(companyId: string, id: string, userId: string): Promise<R<{ id: string }>> {
  const c = await getComplaint(companyId, id)
  if (!c) return { error: 'Nie znaleziono reklamacji.' }
  if (c.service_order_id) return { id: c.service_order_id }
  if (!(await getCompanyModules(companyId)).service_orders)
    return { error: 'Moduł „Zlecenia serwisowe” jest wyłączony w tej firmie.' }
  const o = await createOrder(
    companyId,
    {
      item_kind: 'device',
      item_name: c.product,
      item_serial: c.serial,
      problem: c.description,
      notes: `Reklamacja ${c.number}`,
      customer_name: c.customer_name,
      customer_phone: c.customer_phone,
      customer_email: c.customer_email,
      customer_nip: c.customer_nip,
      customer_address: c.customer_address,
    },
    userId,
  )
  if ('error' in o) return o
  // Dwa kliknięcia naraz: zostaje karta z pierwszego, drugą usuwamy
  const { data: linked, error } = await db()
    .from('complaints')
    .update({ service_order_id: o.id })
    .eq('company_id', companyId)
    .eq('id', id)
    .is('service_order_id', null)
    .select('id')
  if (!error && linked?.length) return { id: o.id }
  const undone = await deleteOrder(companyId, o.id)
  if ('error' in undone) return undone
  if (error) return { error: error.message }
  const first = (await getComplaint(companyId, id))?.service_order_id
  return first ? { id: first } : { error: 'Nie udało się założyć zlecenia. Spróbuj ponownie.' }
}

/** Reklamacje bez odpowiedzi, którym termin mija za 3 dni albo dziś (codzienny cron). */
export async function complaintReminders(today: string): Promise<ModuleReminder[]> {
  const rows = await fetchAllByKey<ComplaintRow & Record<string, unknown>>((after, size) => {
    const q = db()
      .from('complaints')
      .select(COLS)
      .is('answered_on', null)
      .neq('status', 'closed')
      .gte('respond_by', today)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  return rows.flatMap(c => {
    const d = responseDeadline(c, today)
    if (d.state !== 'soon') return []
    const consumer =
      c.basis === 'consumer' ? ' Недолік споживачеві усувають протягом 14 днів, гроші повертають за 7 днів.' : ''
    return [
      {
        company_id: c.company_id,
        key: `complaint:${c.id}:${c.respond_by}:${d.daysLeft === 0 ? 'day' : 'soon'}`,
        title: `Odpowiedz na reklamację ${c.number}`,
        body: `${c.product}${c.customer_name ? `, klient: ${c.customer_name}` : ''}: ${deadlineText(d, c.basis)}.${consumer}`,
        link: `/reklamacje/${c.id}`,
      },
    ]
  })
}
