import { DEFAULT_VAT_RATE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, chunks, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { invoiceItem, type ModuleInvoice } from '@/lib/modules/invoice-source'
import { companyContact } from '@/lib/modules/contact'
import type { ModuleReminder } from '@/lib/modules/reminders'
import { isLineVat } from '@/lib/service-orders/core'
import { round2 } from '@/lib/utils'
import { grossDue } from '@/lib/invoicing/due'
import { isDate, isUuid, num, str } from '@/lib/vehicle-history/core'
import {
  activeIn,
  daysToEnd,
  isLineKind,
  isMonth,
  LINE_KIND_LABEL,
  monthShort,
  monthStart,
  payState,
  prevMonth,
  rentDue,
  waitsForReading,
  type FixedFee,
  type MonthInvoice,
  type MonthLine,
  type Premises,
  type RentMonth,
  type Tenancy,
} from './core'

/**
 * Najem lokali – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

const P_COLS = 'id, name, address, area, notes, active'
const T_COLS =
  'id, premises_id, tenant_name, tenant_phone, tenant_email, tenant_nip, tenant_address, tenant_postal_code, tenant_city, date_from, date_to, rent, price_mode, vat_rate, fees, due_day, deposit, deposit_received_on, deposit_returned, deposit_returned_on, notes'
const M_COLS = 'id, tenancy_id, month, lines, price_mode, paid_on, invoice_id'

const n = (v: unknown) => (v == null ? null : Number(v))
const pRow = (r: unknown): Premises => ({ ...(r as Premises), area: n((r as Premises).area) })
const tRow = (r: unknown): Tenancy => {
  const t = r as Tenancy
  return { ...t, rent: Number(t.rent), deposit: n(t.deposit), deposit_returned: n(t.deposit_returned) }
}
const mRow = (r: unknown) => r as RentMonth
const money = (v: unknown) => {
  const x = num(v)
  return x !== null && x >= 0 && x < 1e9 ? round2(x) : null
}

async function invoicesOf(ids: string[]): Promise<Map<string, MonthInvoice>> {
  const out = new Map<string, MonthInvoice>()
  for (const part of chunks([...new Set(ids)], 100)) {
    const { data, error } = await allRows(
      db()
        .from('sales_invoices')
        .select('id, number, status, payment_status, due_date, gross_total, corrections_total')
        .in('id', part),
    )
    if (error) throw new Error(error.message)
    for (const { gross_total, corrections_total, ...i } of data ?? [])
      out.set(i.id as string, {
        ...(i as MonthInvoice),
        // Faktura skorygowana do zera: najemca nic już nie jest winien
        ...(Number(gross_total) > 0 && grossDue({ gross_total, corrections_total }) <= 0
          ? { payment_status: 'paid' }
          : {}),
      })
  }
  return out
}

/** Lokale, umowy, wybrany miesiąc i ostatnie rozliczenia sprzed niego (stany liczników, zaległości). */
export async function overview(companyId: string, month: string) {
  const [p, t, m, company] = await Promise.all([
    allRows(db().from('rental_premises').select(P_COLS).eq('company_id', companyId).order('name')),
    allRows(
      db().from('rental_tenancies').select(T_COLS).eq('company_id', companyId).order('date_from', { ascending: false }),
    ),
    allRows(
      db()
        .from('rental_months')
        .select(M_COLS)
        .eq('company_id', companyId)
        .lte('month', month)
        .order('month', { ascending: false })
        .order('id'),
    ),
    companyContact(companyId),
  ])
  const error = p.error ?? t.error ?? m.error
  if (error) return { error: error.message }
  try {
    const months = (m.data ?? []).map(mRow)
    const invoices = await invoicesOf(months.map(x => x.invoice_id).filter((x): x is string => !!x))
    // Do przeglądarki idzie wybrany miesiąc, ostatnie rozliczenie każdej umowy i to, co niezapłacone
    const last = new Set<string>()
    const keep = months.filter(x => {
      if (x.month === month) return true
      const first = !last.has(x.tenancy_id)
      last.add(x.tenancy_id)
      return first || (!x.paid_on && invoices.get(x.invoice_id ?? '')?.payment_status !== 'paid')
    })
    return {
      premises: (p.data ?? []).map(pRow),
      tenancies: (t.data ?? []).map(tRow),
      months: keep,
      invoices: Object.fromEntries(
        keep.filter(x => x.invoice_id).map(x => [x.invoice_id, invoices.get(x.invoice_id!)]),
      ),
      company,
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/* ---------- lokale ---------- */

export async function savePremises(companyId: string, b: Record<string, unknown>, id?: string): Promise<R<Premises>> {
  const name = str(b.name, 200)
  if (!name) return { error: 'Wpisz nazwę lokalu.' }
  const fields = {
    name,
    address: str(b.address, 300),
    area: money(b.area),
    notes: str(b.notes, 2000),
    active: b.active !== false,
  }
  const q = id
    ? db().from('rental_premises').update(fields).eq('company_id', companyId).eq('id', id)
    : db()
        .from('rental_premises')
        .insert({ ...fields, company_id: companyId })
  const { data, error } = await q.select(P_COLS).single()
  return error ? { error: error.message } : pRow(data)
}

export async function deletePremises(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { data, error: readError } = await db()
    .from('rental_tenancies')
    .select('id')
    .eq('company_id', companyId)
    .eq('premises_id', id)
    .limit(1)
  if (readError) return { error: readError.message }
  if (data?.length) return { error: 'Ten lokal ma umowę najmu. Najpierw usuń umowę albo odznacz „Na wynajem”.' }
  const { error } = await db().from('rental_premises').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- umowy ---------- */

function cleanFees(v: unknown): FixedFee[] | null {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > 30) return null
  const out: FixedFee[] = []
  for (const f of v as Record<string, unknown>[]) {
    const name = str(f?.name, 200)
    const price = money(f?.price)
    if (!name || price === null) return null
    out.push({ name, price, vat_rate: isLineVat(f.vat_rate) ? f.vat_rate : DEFAULT_VAT_RATE })
  }
  return out
}

export async function saveTenancy(
  companyId: string,
  b: Record<string, unknown>,
  userId: string,
  id?: string,
): Promise<R<Tenancy>> {
  const tenant_name = str(b.tenant_name, 200)
  const rent = money(b.rent)
  const fees = cleanFees(b.fees)
  const due_day = num(b.due_day) ?? 10
  if (!tenant_name) return { error: 'Wpisz najemcę.' }
  if (rent === null) return { error: 'Wpisz miesięczny czynsz.' }
  if (!isDate(b.date_from)) return { error: 'Podaj, od kiedy trwa najem.' }
  if (isDate(b.date_to) && b.date_to < b.date_from) return { error: 'Koniec umowy jest przed jej początkiem.' }
  if (!fees) return { error: 'Sprawdź stałe opłaty: każda potrzebuje nazwy i kwoty.' }
  if (!Number.isInteger(due_day) || due_day < 1 || due_day > 31)
    return { error: 'Dzień płatności to liczba od 1 do 31.' }
  const { data: premises } = isUuid(b.premises_id)
    ? await db().from('rental_premises').select('id').eq('company_id', companyId).eq('id', b.premises_id).maybeSingle()
    : { data: null }
  if (!premises) return { error: 'Wybierz lokal.' }
  const fields = {
    premises_id: premises.id,
    tenant_name,
    tenant_phone: str(b.tenant_phone, 80),
    tenant_email: str(b.tenant_email, 200),
    tenant_nip:
      String(b.tenant_nip ?? '')
        .replace(/\D/g, '')
        .slice(0, 10) || null,
    tenant_address: str(b.tenant_address, 200),
    tenant_postal_code: str(b.tenant_postal_code, 20),
    tenant_city: str(b.tenant_city, 120),
    date_from: b.date_from,
    date_to: isDate(b.date_to) ? b.date_to : null,
    rent,
    price_mode: b.price_mode === 'gross' ? 'gross' : 'net',
    vat_rate: isLineVat(b.vat_rate) ? b.vat_rate : DEFAULT_VAT_RATE,
    fees,
    due_day,
    deposit: money(b.deposit),
    deposit_received_on: isDate(b.deposit_received_on) ? b.deposit_received_on : null,
    deposit_returned: money(b.deposit_returned),
    deposit_returned_on: isDate(b.deposit_returned_on) ? b.deposit_returned_on : null,
    notes: str(b.notes, 4000),
  }
  const q = id
    ? db().from('rental_tenancies').update(fields).eq('company_id', companyId).eq('id', id)
    : db()
        .from('rental_tenancies')
        .insert({ ...fields, company_id: companyId, created_by: userId })
  const { data, error } = await q.select(T_COLS).single()
  return error ? { error: error.message } : tRow(data)
}

export async function deleteTenancy(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { data, error: readError } = await db()
    .from('rental_months')
    .select('id')
    .eq('company_id', companyId)
    .eq('tenancy_id', id)
    .limit(1)
  if (readError) return { error: readError.message }
  if (data?.length) return { error: 'Ta umowa ma rozliczone miesiące. Zamiast usuwać, wpisz datę końca umowy.' }
  const { error } = await db().from('rental_tenancies').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- miesiąc ---------- */

const meter = (v: unknown) => {
  const x = num(v)
  return x !== null && x >= 0 && x < 1e9 ? Math.round(x * 1000) / 1000 : null
}

function cleanLines(v: unknown): MonthLine[] | null {
  if (!Array.isArray(v) || v.length > 60) return null
  const out: MonthLine[] = []
  for (const x of v as Record<string, unknown>[]) {
    const name = str(x?.name, 200)
    // Cena jednostkowa mediów bywa ułamkiem grosza (np. 0,6212 zł/kWh)
    const price = num(x?.price)
    if (!name || price === null || Math.abs(price) >= 1e8) return null
    out.push({
      kind: isLineKind(x.kind) ? x.kind : 'other',
      name,
      unit: str(x.unit, 20) ?? 'usł.',
      qty: meter(x.qty),
      price: Math.round(price * 10_000) / 10_000,
      vat_rate: isLineVat(x.vat_rate) ? x.vat_rate : DEFAULT_VAT_RATE,
      meter_from: meter(x.meter_from),
      meter_to: meter(x.meter_to),
    })
  }
  return out
}

/** Zapis rozliczenia miesiąca (pozycje i ręczne „Zapłacone”). Miesiąca z fakturą nie zmieniamy. */
export async function saveMonth(companyId: string, b: Record<string, unknown>, userId: string): Promise<R<RentMonth>> {
  if (!isMonth(b.month) || !isUuid(b.tenancy_id)) return { error: 'Wybierz umowę i miesiąc.' }
  const [{ data: tenancy }, { data: old, error: oldError }] = await Promise.all([
    db().from('rental_tenancies').select(T_COLS).eq('company_id', companyId).eq('id', b.tenancy_id).maybeSingle(),
    db()
      .from('rental_months')
      .select(M_COLS)
      .eq('company_id', companyId)
      .eq('tenancy_id', b.tenancy_id)
      .eq('month', b.month)
      .maybeSingle(),
  ])
  if (oldError) return { error: oldError.message }
  if (!tenancy) return { error: 'Nie znaleziono umowy.' }
  const t = tRow(tenancy)
  if (!old && !activeIn(t, b.month)) return { error: 'Umowa nie trwa w tym miesiącu.' }
  const row: Record<string, unknown> = {}
  if ('lines' in b) {
    if (old?.invoice_id) return { error: 'Ten miesiąc ma fakturę. Zmień ją korektą albo usuń szkic faktury.' }
    const lines = cleanLines(b.lines)
    if (!lines?.length) return { error: 'Sprawdź pozycje: każda potrzebuje nazwy i ceny.' }
    row.lines = lines
    row.price_mode = t.price_mode
  } else if (!old) return { error: 'Najpierw zapisz rozliczenie miesiąca.' }
  if ('paid_on' in b) row.paid_on = isDate(b.paid_on) ? b.paid_on : null
  if (row.paid_on && waitsForReading((row.lines ?? old?.lines ?? []) as MonthLine[]))
    return { error: 'Najpierw uzupełnij odczyty liczników.' }
  const { data, error } = await db()
    .from('rental_months')
    .upsert(
      {
        ...row,
        company_id: companyId,
        tenancy_id: b.tenancy_id,
        month: b.month,
        ...(old ? {} : { created_by: userId }),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenancy_id,month' },
    )
    .select(M_COLS)
    .single()
  return error ? { error: error.message } : mRow(data)
}

/* ---------- faktura ---------- */

export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<ModuleInvoice>> {
  if (ids.length !== 1) return { error: 'Wybierz jedno rozliczenie.' }
  const { data } = await db()
    .from('rental_months')
    .select(M_COLS)
    .eq('company_id', companyId)
    .eq('id', ids[0])
    .maybeSingle()
  if (!data) return { error: 'Nie znaleziono rozliczenia.' }
  const m = mRow(data)
  if (waitsForReading(m.lines)) return { error: 'Najpierw uzupełnij odczyty liczników w rozliczeniu miesiąca.' }
  const { data: td } = await db()
    .from('rental_tenancies')
    .select(T_COLS)
    .eq('company_id', companyId)
    .eq('id', m.tenancy_id)
    .single()
  const t = tRow(td)
  const { data: p } = await db().from('rental_premises').select('name, address').eq('id', t.premises_id).maybeSingle()
  const period = monthShort(m.month)
  return {
    ids: m.invoice_id ? [] : [m.id],
    calc_from: m.price_mode,
    buyer: {
      name: t.tenant_name,
      nip: t.tenant_nip ?? '',
      address: t.tenant_address ?? '',
      postal_code: t.tenant_postal_code ?? '',
      city: t.tenant_city ?? '',
      email: t.tenant_email ?? '',
    },
    items: m.lines
      .filter(l => l.qty !== 0 && l.price !== 0)
      .map(l => {
        const what = l.kind === 'rent' ? `${LINE_KIND_LABEL.rent}: ${p?.name ?? ''}` : l.name
        const reading = l.meter_to === null ? '' : `, licznik ${l.meter_from ?? 0}–${l.meter_to}`
        const name = `${what}, ${period}${reading}`
        // Faktura ma cenę w groszach: gdy cena mediów jest dokładniejsza, idzie jedna pozycja z wyliczoną kwotą
        return round2(l.price) === l.price
          ? invoiceItem(name, l.unit, l.qty ?? 1, l.price, l.vat_rate)
          : invoiceItem(`${name} (${l.qty} ${l.unit} × ${l.price})`, 'usł.', 1, (l.qty ?? 1) * l.price, l.vat_rate)
      }),
    due_date: rentDue(t.due_day, m.month),
    ...(m.paid_on ? { paid_on: m.paid_on } : {}),
    notes: [`Najem ${period}`, p?.name, p?.address].filter(Boolean).join(', '),
    already_invoiced: m.invoice_id ? 1 : 0,
  }
}

export async function linkInvoice(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  const { error } = await db()
    .from('rental_months')
    .update({ invoice_id: invoiceId })
    .eq('company_id', companyId)
    .in('id', ids)
    .is('invoice_id', null)
  if (error) throw new Error(error.message)
}

/* ---------- przypomnienia ---------- */

/** Codzienny cron: miesiące nierozliczone po terminie, niezapłacone czynsze i kończące się umowy. */
export async function rentReminders(today: string): Promise<ModuleReminder[]> {
  const month = today.slice(0, 7)
  const byKey = <T extends Record<string, unknown>>(table: string, cols: string) =>
    fetchAllByKey<T>((after, size) => {
      let q = db().from(table).select(cols).order('id').limit(size)
      q = table === 'rental_months' ? q.gte('month', prevMonth(month)).lte('month', month) : q
      if (table === 'rental_tenancies') q = q.or(`date_to.is.null,date_to.gte.${monthStart(prevMonth(month))}`)
      // Kolumny są w zmiennej, więc typ wiersza podajemy sami
      return (after ? q.gt('id', after) : q).returns<T[]>()
    }, 'id')
  const tenancies = await byKey<Tenancy & { company_id: string } & Record<string, unknown>>(
    'rental_tenancies',
    `company_id, ${T_COLS}`,
  )
  if (!tenancies.length) return []
  const [months, premises] = await Promise.all([
    byKey<RentMonth & Record<string, unknown>>('rental_months', M_COLS),
    byKey<{ id: string; name: string } & Record<string, unknown>>('rental_premises', 'id, name'),
  ])
  const invoices = await invoicesOf(months.map(m => m.invoice_id).filter((x): x is string => !!x))
  const nameOf = new Map(premises.map(p => [p.id, p.name]))
  const monthOf = new Map(months.map(m => [`${m.tenancy_id}|${m.month}`, m]))
  const out: ModuleReminder[] = []
  const link = '/najem'
  for (const t of tenancies) {
    const place = `${nameOf.get(t.premises_id) ?? 'Lokal'}, ${t.tenant_name}`
    for (const mo of [prevMonth(month), month]) {
      if (!activeIn(t, mo)) continue
      const m = monthOf.get(`${t.id}|${mo}`) ?? null
      const invoice = invoices.get(m?.invoice_id ?? '') ?? null
      const unsettled = !m && mo === month && rentDue(t.due_day, mo) < today
      if (!unsettled && payState(m, invoice, t.due_day, mo, today) !== 'overdue') continue
      out.push({
        company_id: t.company_id,
        key: `rent:${t.id}:${mo}`,
        title: m ? `Czynsz po terminie: ${place}` : `Rozlicz najem: ${place}`,
        body: m
          ? `Najem ${monthShort(mo)} nie jest zapłacony. Sprawdź wpłatę albo przypomnij najemcy.`
          : `Minął termin płatności za ${monthShort(mo)}, a miesiąc nie jest jeszcze rozliczony.`,
        link,
      })
    }
    const left = daysToEnd(t.date_to, today)
    if (left !== null && left >= 0 && left <= 30)
      out.push({
        company_id: t.company_id,
        key: `rent-end:${t.id}:${t.date_to}`,
        title: `Kończy się umowa najmu: ${place}`,
        body: `Umowa trwa do ${t.date_to!.split('-').reverse().join('.')}. Ustal z najemcą przedłużenie albo termin oddania lokalu.`,
        link,
      })
  }
  return out
}
