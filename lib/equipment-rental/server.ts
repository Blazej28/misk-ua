import { DEFAULT_VAT_RATE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { invoiceItem, type ModuleInvoice } from '@/lib/modules/invoice-source'
import { openFirst } from '@/lib/modules/open-first'
import { companyContact } from '@/lib/modules/contact'
import type { ModuleReminder } from '@/lib/modules/reminders'
import { isLineVat } from '@/lib/service-orders/core'
import { round2 } from '@/lib/utils'
import { isDate, isUuid, num, str, todayLocal } from '@/lib/vehicle-history/core'
import {
  addDays,
  DEFAULT_TERMS,
  freeQty,
  lateDays,
  pricedLines,
  rentalNumber,
  type Booking,
  type Equipment,
  type Rental,
  type RentalLine,
} from './core'

/**
 * Wypożyczalnia sprzętu – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

const EQ_COLS = 'id, name, code, qty, daily_rate, deposit, replacement_value, vat_rate, active, notes'
const COLS =
  'id, company_id, number, status, date_from, date_to, issued_on, returned_on, day_count, days, price_mode, lines, deposit, deposit_returned, condition_out, condition_in, terms, notes, customer_name, customer_phone, customer_email, customer_nip, customer_address, customer_postal_code, customer_city, invoice_id'

const n = (v: unknown) => (v == null ? null : Number(v))
const eqRow = (r: unknown): Equipment => {
  const e = r as Equipment
  return {
    ...e,
    daily_rate: n(e.daily_rate),
    deposit: n(e.deposit),
    replacement_value: n(e.replacement_value),
  }
}
const row = (r: unknown): Rental => {
  const x = r as Rental
  return { ...x, deposit: n(x.deposit), deposit_returned: n(x.deposit_returned) }
}
const money = (v: unknown) => {
  const x = num(v)
  return x !== null && x >= 0 && x < 1e9 ? round2(x) : null
}

export async function listAll(
  companyId: string,
  onlyOpen = false,
): Promise<R<{ rentals: Rental[]; equipment: Equipment[] }>> {
  const query = () =>
    db()
      .from('equipment_rentals')
      .select(COLS)
      .eq('company_id', companyId)
      .order('date_from', { ascending: false })
      .order('created_at', { ascending: false })
  const [r, e] = await Promise.all([
    onlyOpen ? openFirst(query, ['reserved', 'out']) : allRows(query()),
    allRows(db().from('rental_equipment').select(EQ_COLS).eq('company_id', companyId).order('name')),
  ])
  if (r.error) return { error: r.error.message }
  if (e.error) return { error: e.error.message }
  return { rentals: (r.data ?? []).map(row), equipment: (e.data ?? []).map(eqRow) }
}

/* ---------- sprzęt ---------- */

export async function saveEquipment(companyId: string, b: Record<string, unknown>, id?: string): Promise<R<Equipment>> {
  const name = str(b.name, 200)
  const qty = num(b.qty)
  if (!name) return { error: 'Wpisz nazwę sprzętu.' }
  if (qty === null || !Number.isInteger(qty) || qty < 1 || qty > 100_000)
    return { error: 'Liczba sztuk to liczba całkowita, co najmniej 1.' }
  const fields = {
    name,
    qty,
    code: str(b.code, 80),
    daily_rate: money(b.daily_rate),
    deposit: money(b.deposit),
    replacement_value: money(b.replacement_value),
    vat_rate: isLineVat(b.vat_rate) ? b.vat_rate : DEFAULT_VAT_RATE,
    active: b.active !== false,
    notes: str(b.notes, 1000),
  }
  const q = id
    ? db().from('rental_equipment').update(fields).eq('company_id', companyId).eq('id', id)
    : db()
        .from('rental_equipment')
        .insert({ ...fields, company_id: companyId })
  const { data, error } = await q.select(EQ_COLS).single()
  return error ? { error: error.message } : eqRow(data)
}

export async function deleteEquipment(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { data, error: readError } = await db()
    .from('equipment_rentals')
    .select('number')
    .eq('company_id', companyId)
    .contains('lines', JSON.stringify([{ item_id: id }]))
    .limit(1)
  if (readError) return { error: readError.message }
  if (data?.length)
    return { error: `Ten sprzęt jest na wypożyczeniu ${data[0].number}. Zamiast usuwać, odznacz „Do wypożyczenia”.` }
  const { error } = await db().from('rental_equipment').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- wypożyczenia ---------- */

function cleanLines(v: unknown): RentalLine[] | null {
  if (!Array.isArray(v) || v.length > 100) return null
  const out: RentalLine[] = []
  for (const x of v as Record<string, unknown>[]) {
    const name = str(x?.name, 200)
    const qty = num(x?.qty)
    const price = num(x?.price)
    if (!name || qty === null || qty <= 0 || qty > 100_000 || price === null || price < 0 || price >= 1e8) return null
    const item_id = isUuid(x.item_id) ? x.item_id : null
    if (item_id && !Number.isInteger(qty)) return null
    out.push({
      item_id,
      name,
      qty: round2(qty),
      price: round2(price),
      per: x.per === 'once' ? 'once' : 'day',
      vat_rate: isLineVat(x.vat_rate) ? x.vat_rate : DEFAULT_VAT_RATE,
    })
  }
  return out
}

/** Czy wybrany sprzęt jest wolny w tym okresie. Zwraca komunikat dla użytkownika albo null. */
async function conflict(
  companyId: string,
  r: { lines: RentalLine[]; date_from: string; date_to: string },
  except?: string,
  /** Tylko wypożyczenia zapisane przed tym numerem (z innego roku: wszystkie) */
  before?: { year: number; seq: number },
): Promise<string | null> {
  const ids = [...new Set(r.lines.map(l => l.item_id).filter((x): x is string => !!x))]
  if (!ids.length) return null
  const [eq, open] = await Promise.all([
    db().from('rental_equipment').select(EQ_COLS).eq('company_id', companyId).in('id', ids),
    allRows(
      db()
        .from('equipment_rentals')
        .select('id, number, year, seq, status, date_from, date_to, issued_on, lines')
        .eq('company_id', companyId)
        .in('status', ['reserved', 'out'])
        .order('id'),
    ),
  ])
  if (eq.error || open.error) return (eq.error ?? open.error)!.message
  const bookings = (open.data ?? []).filter(
    o => !before || o.year !== before.year || Number(o.seq) < before.seq,
  ) as unknown as Booking[]
  const items = (eq.data ?? []).map(eqRow)
  if (items.length !== ids.length) return 'Nie znaleziono wybranego sprzętu. Odśwież stronę.'
  for (const item of items) {
    const want = r.lines.filter(l => l.item_id === item.id).reduce((s, l) => s + l.qty, 0)
    const f = freeQty(item, bookings, r.date_from, r.date_to, todayLocal(), except)
    if (want > f.free)
      return `„${item.name}”: w tym okresie wolnych sztuk jest ${Math.max(0, f.free)}, a potrzeba ${want}.${f.numbers.length ? ` Zajęte przez: ${f.numbers.slice(0, 5).join(', ')}.` : ''}`
  }
  return null
}

const TEXT: [string, number][] = [
  ['customer_name', 200],
  ['customer_phone', 80],
  ['customer_email', 200],
  ['customer_address', 200],
  ['customer_postal_code', 20],
  ['customer_city', 120],
  ['condition_out', 4000],
  ['condition_in', 4000],
  ['terms', 8000],
  ['notes', 4000],
]

function fields(b: Record<string, unknown>): R<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  for (const [k, max] of TEXT) if (k in b) out[k] = str(b[k], max)
  if ('customer_nip' in b)
    out.customer_nip =
      String(b.customer_nip ?? '')
        .replace(/\D/g, '')
        .slice(0, 10) || null
  for (const k of ['date_from', 'date_to']) if (isDate(b[k])) out[k] = b[k]
  if (b.day_count === 'each' || b.day_count === 'night') out.day_count = b.day_count
  if (b.price_mode === 'net' || b.price_mode === 'gross') out.price_mode = b.price_mode
  for (const k of ['deposit', 'deposit_returned']) if (k in b) out[k] = money(b[k])
  if ('days' in b) {
    const d = num(b.days)
    if (d !== null && (!Number.isInteger(d) || d < 1 || d > 3660))
      return { error: 'Dni do rozliczenia to liczba całkowita od 1.' }
    out.days = d
  }
  if ('lines' in b) {
    const lines = cleanLines(b.lines)
    if (!lines) return { error: 'Sprawdź pozycje: każda potrzebuje nazwy, liczby sztuk i ceny.' }
    out.lines = lines
  }
  return out
}

export async function createRental(companyId: string, b: Record<string, unknown>, userId: string): Promise<R<Rental>> {
  const f = fields(b)
  if ('error' in f) return f as { error: string }
  const lines = (f.lines ?? []) as RentalLine[]
  if (!f.date_from || !f.date_to) return { error: 'Podaj, od kiedy do kiedy klient wypożycza sprzęt.' }
  if ((f.date_to as string) < (f.date_from as string)) return { error: 'Data zwrotu jest przed datą wydania.' }
  if (!lines.length) return { error: 'Dodaj sprzęt do wypożyczenia.' }
  const date_from = f.date_from as string
  const bad = await conflict(companyId, { lines, date_from, date_to: f.date_to as string })
  if (bad) return { error: bad }
  const year = Number(date_from.slice(0, 4))
  const { data: prev } = await db()
    .from('equipment_rentals')
    .select('terms')
    .eq('company_id', companyId)
    .not('terms', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  for (let i = 0; i < 5; i++) {
    const { data: last, error: readError } = await db()
      .from('equipment_rentals')
      .select('seq')
      .eq('company_id', companyId)
      .eq('year', year)
      .order('seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (readError) return { error: readError.message }
    const seq = Number(last?.seq ?? 0) + 1
    const { data, error } = await db()
      .from('equipment_rentals')
      .insert({
        terms: (prev?.terms as string | undefined) ?? DEFAULT_TERMS,
        ...f,
        company_id: companyId,
        year,
        seq,
        number: rentalNumber(seq, year),
        created_by: userId,
      })
      .select(COLS)
      .single()
    if (!error) {
      // Dwie osoby rezerwują ostatnią sztukę naraz: obie przeszły sprawdzenie wyżej. Po zapisie liczymy jeszcze raz
      // i zostaje rezerwacja zapisana wcześniej (niższy numer), a późniejsza znika.
      const saved = row(data)
      const taken = await conflict(companyId, saved, saved.id, { year, seq })
      if (!taken) return saved
      const { error: e } = await db().from('equipment_rentals').delete().eq('company_id', companyId).eq('id', saved.id)
      return { error: e?.message ?? taken }
    }
    // Numer zajęty przez drugą osobę zapisującą w tej samej chwili: bierzemy następny
    if (error.code !== '23505') return { error: error.message }
  }
  return { error: 'Nie udało się nadać numeru wypożyczenia. Spróbuj ponownie.' }
}

async function getRental(companyId: string, id: string): Promise<Rental | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('equipment_rentals')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? row(data) : null
}

export async function rentalDetails(companyId: string, id: string) {
  const rental = await getRental(companyId, id)
  if (!rental) return { error: 'Nie znaleziono wypożyczenia.' }
  const [company, invoice, all] = await Promise.all([
    companyContact(companyId),
    rental.invoice_id
      ? db().from('sales_invoices').select('number').eq('id', rental.invoice_id).maybeSingle()
      : Promise.resolve({ data: null }),
    allRows(db().from('rental_equipment').select(EQ_COLS).eq('company_id', companyId).order('name')),
  ])
  if (all.error) return { error: all.error.message }
  return {
    rental,
    company,
    invoice_number: (invoice.data?.number as string | undefined) ?? null,
    equipment: (all.data ?? []).map(eqRow),
  }
}

/** Zmiana danych albo krok: action = issue (wydanie), return (zwrot), undo (cofnięcie kroku), cancel. */
export async function updateRental(companyId: string, id: string, b: Record<string, unknown>): Promise<R<Rental>> {
  const r = await getRental(companyId, id)
  if (!r) return { error: 'Nie znaleziono wypożyczenia.' }
  const patch = fields(b)
  if ('error' in patch) return patch as { error: string }
  const day = isDate(b.day) ? b.day : todayLocal()
  if (b.action === 'issue') {
    if (r.status !== 'reserved') return { error: 'Sprzęt jest już wydany.' }
    Object.assign(patch, { status: 'out', issued_on: day })
    if (day > r.date_to) return { error: 'Termin zwrotu już minął. Najpierw popraw daty wypożyczenia.' }
  } else if (b.action === 'return') {
    if (r.status !== 'out') return { error: 'Ten sprzęt nie jest wydany.' }
    if (day < (r.issued_on ?? r.date_from)) return { error: 'Data zwrotu jest przed datą wydania.' }
    Object.assign(patch, { status: 'returned', returned_on: day })
  } else if (b.action === 'undo') {
    if (r.status === 'out') Object.assign(patch, { status: 'reserved', issued_on: null })
    else if (r.status === 'returned') Object.assign(patch, { status: 'out', returned_on: null })
    else if (r.status === 'cancelled') patch.status = 'reserved'
  } else if (b.action === 'cancel') {
    if (r.invoice_id) return { error: 'Wypożyczenie ma fakturę, więc nie można go anulować.' }
    if (r.status !== 'reserved') return { error: 'Anulować można tylko rezerwację.' }
    patch.status = 'cancelled'
  }
  const priced = ['lines', 'days', 'day_count', 'price_mode'].some(
    k => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(r[k as keyof Rental]),
  )
  if (r.invoice_id && priced) return { error: 'Wypożyczenie jest na fakturze, więc pozycji i dni nie można zmienić.' }
  const next = { ...r, ...patch } as Rental
  if (next.date_to < next.date_from) return { error: 'Data zwrotu jest przed datą wydania.' }
  if ('lines' in patch && !next.lines.length) return { error: 'Dodaj sprzęt do wypożyczenia.' }
  const occupies = next.status === 'reserved' || next.status === 'out'
  const moved =
    'lines' in patch ||
    next.date_from !== r.date_from ||
    next.date_to !== r.date_to ||
    b.action === 'undo' ||
    // Wydanie przed terminem rezerwacji: sprzęt może być jeszcze u poprzedniego klienta
    (b.action === 'issue' && day < next.date_from)
  if (occupies && moved) {
    const from = next.issued_on ?? next.date_from
    const bad = await conflict(companyId, { lines: next.lines, date_from: from, date_to: next.date_to }, id)
    if (bad) return { error: bad }
  }
  if (!Object.keys(patch).length) return r
  let q = db()
    .from('equipment_rentals')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
  // Faktura wystawiona w tej samej chwili wygrywa: nie anulujemy i nie zmieniamy pozycji pod gotową fakturą
  if (b.action === 'cancel' || priced) q = q.is('invoice_id', null)
  const { data, error } = await q.select(COLS).maybeSingle()
  if (error) return { error: error.message }
  if (!data) return { error: 'Ktoś właśnie zmienił to wypożyczenie. Odśwież stronę.' }
  const saved = row(data)
  if (occupies && moved) {
    // Ktoś w tej samej chwili zajął ten sam sprzęt: po zapisie liczymy jeszcze raz i w razie braku wraca poprzedni stan
    const from = saved.issued_on ?? saved.date_from
    const bad = await conflict(companyId, { lines: saved.lines, date_from: from, date_to: saved.date_to }, id)
    if (bad) {
      const back = Object.fromEntries(Object.keys(patch).map(k => [k, r[k as keyof Rental] ?? null]))
      const { error: e } = await db()
        .from('equipment_rentals')
        .update({ ...back, updated_at: new Date().toISOString() })
        .eq('company_id', companyId)
        .eq('id', id)
      return { error: e?.message ?? bad }
    }
  }
  return saved
}

export async function deleteRental(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const r = await getRental(companyId, id)
  if (!r) return { error: 'Nie znaleziono wypożyczenia.' }
  if (r.invoice_id) return { error: 'Wypożyczenie ma fakturę, więc nie można go usunąć.' }
  if (r.status === 'out') return { error: 'Sprzęt jest u klienta. Najpierw zapisz zwrot.' }
  // Warunek także w zapisie: faktura mogła powstać między sprawdzeniem a usunięciem
  const { data, error } = await db()
    .from('equipment_rentals')
    .delete()
    .eq('company_id', companyId)
    .eq('id', id)
    .is('invoice_id', null)
    .select('id')
  if (error) return { error: error.message }
  return data.length ? { ok: true } : { error: 'Ktoś właśnie zmienił to wypożyczenie. Odśwież stronę.' }
}

/* ---------- faktura ---------- */

export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<ModuleInvoice>> {
  const r = ids.length === 1 ? await getRental(companyId, ids[0]) : null
  if (!r) return { error: 'Nie znaleziono wypożyczenia.' }
  if (r.status === 'cancelled') return { error: 'Wypożyczenie jest anulowane.' }
  const pl = (d: string) => d.split('-').reverse().join('.')
  return {
    ids: r.invoice_id ? [] : [r.id],
    calc_from: r.price_mode,
    buyer: {
      name: r.customer_name ?? '',
      nip: r.customer_nip ?? '',
      address: r.customer_address ?? '',
      postal_code: r.customer_postal_code ?? '',
      city: r.customer_city ?? '',
      email: r.customer_email ?? '',
    },
    // Ilość = sztuki × dni, żeby cena jednostkowa była stawką za dzień
    items: pricedLines(r).map(l =>
      l.per === 'day'
        ? invoiceItem(
            `Wynajem: ${l.name}${l.qty === 1 ? '' : ` (${l.qty} szt. × ${l.days} dni)`}`,
            'dzień',
            round2(l.qty * l.days),
            l.price,
            l.vat_rate,
          )
        : invoiceItem(l.name, 'szt.', l.qty, l.price, l.vat_rate),
    ),
    notes: `Wypożyczenie ${r.number}, okres od ${pl(r.issued_on ?? r.date_from)} do ${pl(r.returned_on ?? r.date_to)}`,
    already_invoiced: r.invoice_id ? 1 : 0,
  }
}

export async function linkInvoice(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  const { error } = await db()
    .from('equipment_rentals')
    .update({ invoice_id: invoiceId })
    .eq('company_id', companyId)
    .in('id', ids)
    .neq('status', 'cancelled')
    .is('invoice_id', null)
  if (error) throw new Error(error.message)
}

/** Zwroty na dziś i jutro oraz sprzęt dzień po terminie (codzienny cron). */
export async function rentalReminders(today: string): Promise<ModuleReminder[]> {
  const rows = await fetchAllByKey<Rental & Record<string, unknown>>((after, size) => {
    const q = db()
      .from('equipment_rentals')
      .select(COLS)
      .eq('status', 'out')
      .lte('date_to', addDays(today, 1))
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  return rows.map(r => {
    const late = lateDays(r, today)
    const who = [r.customer_name, r.customer_phone].filter(Boolean).join(', tel. ')
    return {
      company_id: r.company_id,
      // Po terminie przypominamy raz, a nie co dzień
      key: `rental:${r.id}:${r.date_to}:${late ? 'late' : 'due'}`,
      title: late ? `Sprzęt po terminie zwrotu: ${r.number}` : `Zwrot sprzętu: ${r.number}`,
      body: `${r.lines
        .map(l => l.name)
        .join(', ')
        .slice(0, 200)}${who ? `, klient: ${who}` : ''}. Termin zwrotu: ${r.date_to.split('-').reverse().join('.')}.`,
      link: `/wypozyczalnia/${r.id}`,
    }
  })
}
