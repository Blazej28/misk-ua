import { DEFAULT_VAT_RATE } from '@/lib/country'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, chunks, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { invoiceItem, type ModuleInvoice } from '@/lib/modules/invoice-source'
import type { ModuleReminder } from '@/lib/modules/reminders'
import { isLineVat } from '@/lib/service-orders/core'
import { round2 } from '@/lib/utils'
import { isDate, isUuid, num, str, todayLocal } from '@/lib/vehicle-history/core'
import {
  addDays,
  entriesLeft,
  passNumber,
  passStatus,
  entryProblem,
  usedEntries,
  validTo,
  type Pass,
  type PassType,
  type PassUse,
} from './core'

/**
 * Karnety i pakiety usług – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

const TYPE_COLS = 'id, name, entries, valid_days, price, vat_rate, active, notes'
const COLS =
  'id, company_id, number, type_id, name, entries, valid_from, valid_to, price, vat_rate, paid_on, cancelled, uses, notes, sold_on, customer_name, customer_phone, customer_email, customer_nip, customer_address, customer_postal_code, customer_city, invoice_id, updated_at'

export type SoldPass = Pass & { sold_on: string }
const row = (r: unknown): SoldPass => ({ ...(r as SoldPass), price: Number((r as Pass).price) })
const typeRow = (r: unknown): PassType => ({ ...(r as PassType), price: Number((r as PassType).price) })

const money = (v: unknown) => {
  const x = num(v)
  return x !== null && x >= 0 && x < 1e8 ? round2(x) : null
}
/** Liczba całkowita od 1; puste = null (bez limitu), błędna = undefined. */
const whole = (v: unknown, max: number): number | null | undefined => {
  if (v == null || String(v).trim() === '') return null
  const x = num(v)
  return x !== null && Number.isInteger(x) && x >= 1 && x <= max ? x : undefined
}

export async function listAll(companyId: string): Promise<R<{ passes: SoldPass[]; types: PassType[] }>> {
  const [p, t] = await Promise.all([
    allRows(
      db()
        .from('service_passes')
        .select(COLS)
        .eq('company_id', companyId)
        .order('sold_on', { ascending: false })
        .order('created_at', { ascending: false }),
    ),
    allRows(db().from('service_pass_types').select(TYPE_COLS).eq('company_id', companyId).order('name')),
  ])
  if (p.error) return { error: p.error.message }
  if (t.error) return { error: t.error.message }
  const passes = (p.data ?? []).map(row)
  // Karnet z zapłaconą fakturą jest zapłacony, choć nikt nie wpisał daty wpłaty przy karnecie
  const open = passes.filter(x => x.invoice_id && !x.paid_on && !x.cancelled)
  for (const part of chunks(open, 100)) {
    const { data, error } = await db()
      .from('sales_invoices')
      .select('id, paid_at, issue_date')
      .eq('company_id', companyId)
      .eq('payment_status', 'paid')
      .in(
        'id',
        part.map(x => x.invoice_id!),
      )
      .limit(part.length)
    if (error) return { error: error.message }
    const paid = new Map((data ?? []).map(i => [i.id as string, String(i.paid_at ?? i.issue_date).slice(0, 10)]))
    for (const x of part) x.paid_on = paid.get(x.invoice_id!) ?? null
  }
  return { passes, types: (t.data ?? []).map(typeRow) }
}

/* ---------- rodzaje karnetów ---------- */

export async function saveType(companyId: string, b: Record<string, unknown>, id?: string): Promise<R<PassType>> {
  const name = str(b.name, 200)
  const price = money(b.price)
  const entries = whole(b.entries, 10_000)
  const valid_days = whole(b.valid_days, 3660)
  if (!name) return { error: 'Wpisz nazwę karnetu.' }
  if (price === null) return { error: 'Wpisz cenę karnetu.' }
  if (entries === undefined) return { error: 'Liczba wejść to liczba całkowita od 1 (puste = bez limitu).' }
  if (valid_days === undefined) return { error: 'Ważność to liczba dni od 1 (puste = bezterminowo).' }
  const fields = {
    name,
    price,
    entries,
    valid_days,
    vat_rate: isLineVat(b.vat_rate) ? b.vat_rate : DEFAULT_VAT_RATE,
    active: b.active !== false,
    notes: str(b.notes, 1000),
  }
  const q = id
    ? db().from('service_pass_types').update(fields).eq('company_id', companyId).eq('id', id)
    : db()
        .from('service_pass_types')
        .insert({ ...fields, company_id: companyId })
  const { data, error } = await q.select(TYPE_COLS).single()
  return error ? { error: error.message } : typeRow(data)
}

/** Sprzedane karnety zostają: mają własną nazwę, cenę i liczbę wejść. */
export async function deleteType(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('service_pass_types').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- karnety klientów ---------- */

const TEXT: [string, number][] = [
  ['customer_name', 200],
  ['customer_phone', 80],
  ['customer_email', 200],
  ['customer_address', 200],
  ['customer_postal_code', 20],
  ['customer_city', 120],
  ['notes', 2000],
]

function fields(b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, max] of TEXT) if (k in b) out[k] = str(b[k], max)
  if ('customer_nip' in b)
    out.customer_nip =
      String(b.customer_nip ?? '')
        .replace(/\D/g, '')
        .slice(0, 10) || null
  if (isDate(b.valid_from)) out.valid_from = b.valid_from
  if ('valid_to' in b) out.valid_to = isDate(b.valid_to) ? b.valid_to : null
  if ('paid_on' in b) out.paid_on = isDate(b.paid_on) ? b.paid_on : null
  if ('price' in b) out.price = money(b.price)
  return out
}

/** Sprzedaż karnetu: rodzaj z listy, pierwszy dzień ważności, klient, data wpłaty. */
export async function sellPass(companyId: string, b: Record<string, unknown>, userId: string): Promise<R<SoldPass>> {
  if (!isUuid(b.type_id)) return { error: 'Wybierz rodzaj karnetu.' }
  const { data: t, error: typeError } = await db()
    .from('service_pass_types')
    .select(TYPE_COLS)
    .eq('company_id', companyId)
    .eq('id', b.type_id)
    .maybeSingle()
  if (typeError) return { error: typeError.message }
  if (!t) return { error: 'Nie znaleziono rodzaju karnetu. Odśwież stronę.' }
  const type = typeRow(t)
  const f = fields(b)
  if (!f.customer_name) return { error: 'Wpisz, kto kupuje karnet.' }
  const sold_on = todayLocal()
  const valid_from = (f.valid_from as string | undefined) ?? sold_on
  const year = Number(sold_on.slice(0, 4))
  for (let i = 0; i < 5; i++) {
    const { data: last, error: readError } = await db()
      .from('service_passes')
      .select('seq')
      .eq('company_id', companyId)
      .eq('year', year)
      .order('seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (readError) return { error: readError.message }
    const seq = Number(last?.seq ?? 0) + 1
    const { data, error } = await db()
      .from('service_passes')
      .insert({
        ...f,
        valid_from,
        valid_to: validTo(valid_from, type.valid_days),
        price: f.price ?? type.price,
        type_id: type.id,
        name: type.name,
        entries: type.entries,
        vat_rate: type.vat_rate,
        company_id: companyId,
        sold_on,
        year,
        seq,
        number: passNumber(seq, year),
        created_by: userId,
      })
      .select(COLS)
      .single()
    if (!error) return row(data)
    // Numer zajęty przez drugą osobę zapisującą w tej samej chwili: bierzemy następny
    if (error.code !== '23505') return { error: error.message }
  }
  return { error: 'Nie udało się nadać numeru karnetu. Spróbuj ponownie.' }
}

async function getPass(companyId: string, id: string): Promise<SoldPass | null> {
  if (!isUuid(id)) return null
  const { data } = await db().from('service_passes').select(COLS).eq('company_id', companyId).eq('id', id).maybeSingle()
  return data ? row(data) : null
}

/** Zmiana danych albo krok: action = use (wejście), undo (usunięcie wejścia use_id), cancel, restore. */
export async function updatePass(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
  userId: string,
): Promise<R<SoldPass>> {
  // Dwie osoby mogą odnotować wejście jednocześnie: zapis udaje się tylko na niezmienionym karnecie, inaczej od nowa
  for (let i = 0; i < 5; i++) {
    const p = await getPass(companyId, id)
    if (!p) return { error: 'Nie znaleziono karnetu.' }
    const patch = fields(b)
    if (b.action === 'use') {
      const on = isDate(b.on) ? b.on : todayLocal()
      const qty = 'qty' in b ? whole(b.qty, 1000) : 1
      if (!qty) return { error: 'Liczba wejść to liczba całkowita od 1.' }
      const bad = entryProblem(p, on, qty)
      if (bad) return { error: bad }
      if (p.uses.length >= 5000) return { error: 'Karnet ma już 5000 zapisanych wejść. Sprzedaj nowy.' }
      const use: PassUse & { by: string } = { id: crypto.randomUUID(), on, qty, note: str(b.note, 200), by: userId }
      patch.uses = [...p.uses, use].sort((x, y) => x.on.localeCompare(y.on))
    } else if (b.action === 'undo') {
      patch.uses = p.uses.filter(u => u.id !== b.use_id)
    } else if (b.action === 'cancel') {
      if (p.invoice_id)
        return { error: 'Karnet ma fakturę. Najpierw wystaw fakturę korygującą, a potem skróć ważność karnetu.' }
      patch.cancelled = true
    } else if (b.action === 'restore') patch.cancelled = false
    if ('customer_name' in patch && !patch.customer_name) return { error: 'Wpisz, kto kupuje karnet.' }
    if ('price' in patch && patch.price === null) return { error: 'Wpisz cenę karnetu.' }
    if (p.invoice_id && 'price' in patch && patch.price !== p.price)
      return { error: 'Karnet jest na fakturze, więc ceny nie można zmienić.' }
    const next = { ...p, ...patch } as SoldPass
    if (next.valid_to && next.valid_to < next.valid_from)
      return { error: 'Koniec ważności jest przed pierwszym dniem.' }
    if (!Object.keys(patch).length) return p
    const { data, error } = await db()
      .from('service_passes')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('company_id', companyId)
      .eq('id', id)
      .eq('updated_at', p.updated_at)
      .select(COLS)
      .maybeSingle()
    if (error) return { error: error.message }
    if (data) return row(data)
  }
  return { error: 'Ktoś właśnie zmienia ten karnet. Spróbuj ponownie.' }
}

export async function deletePass(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const p = await getPass(companyId, id)
  if (!p) return { error: 'Nie znaleziono karnetu.' }
  if (p.invoice_id) return { error: 'Karnet ma fakturę, więc nie można go usunąć.' }
  if (usedEntries(p)) return { error: 'Karnet ma zapisane wejścia. Zamiast usuwać, anuluj go.' }
  // Warunek także w zapisie: faktura mogła powstać między sprawdzeniem a usunięciem
  const { data, error } = await db()
    .from('service_passes')
    .delete()
    .eq('company_id', companyId)
    .eq('id', id)
    .is('invoice_id', null)
    .select('id')
  if (error) return { error: error.message }
  return data.length ? { ok: true } : { error: 'Ktoś właśnie zmienia ten karnet. Spróbuj ponownie.' }
}

/* ---------- faktura i przypomnienia ---------- */

export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<ModuleInvoice>> {
  const p = ids.length === 1 ? await getPass(companyId, ids[0]) : null
  if (!p) return { error: 'Nie znaleziono karnetu.' }
  if (p.cancelled) return { error: 'Karnet jest anulowany.' }
  return {
    ids: p.invoice_id ? [] : [p.id],
    calc_from: 'gross',
    buyer: {
      name: p.customer_name,
      nip: p.customer_nip ?? '',
      address: p.customer_address ?? '',
      postal_code: p.customer_postal_code ?? '',
      city: p.customer_city ?? '',
      email: p.customer_email ?? '',
    },
    items: [invoiceItem(p.name, 'szt.', 1, p.price, p.vat_rate)],
    notes: `Karnet ${p.number}`,
    ...(p.paid_on ? { paid_on: p.paid_on } : {}),
    already_invoiced: p.invoice_id ? 1 : 0,
  }
}

export async function linkInvoice(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  const { error } = await db()
    .from('service_passes')
    .update({ invoice_id: invoiceId, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .in('id', ids)
    .eq('cancelled', false)
    .is('invoice_id', null)
  if (error) throw new Error(error.message)
}

/** Karnety, którym w ciągu 7 dni kończy się ważność, a zostały wejścia (codzienny cron). */
export async function passReminders(today: string): Promise<ModuleReminder[]> {
  const rows = await fetchAllByKey<SoldPass & Record<string, unknown>>((after, size) => {
    const q = db()
      .from('service_passes')
      .select(COLS)
      .eq('cancelled', false)
      .gte('valid_to', today)
      .lte('valid_to', addDays(today, 7))
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  return rows
    .filter(p => passStatus(p, today) === 'active')
    .map(p => {
      const left = entriesLeft(p)
      const who = [p.customer_name, p.customer_phone].filter(Boolean).join(', tel. ')
      return {
        company_id: p.company_id,
        key: `pass:${p.id}:${p.valid_to}`,
        title: `Kończy się karnet: ${p.customer_name}`,
        body: `${p.name}, ważny do ${p.valid_to!.split('-').reverse().join('.')}${left === null ? '' : `, zostało wejść: ${left}`}. Klient: ${who}. To dobry moment, żeby zaproponować nowy karnet.`,
        link: '/karnety',
      }
    })
}
