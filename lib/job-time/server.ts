import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { getCompanyModules } from '@/lib/modules/server'
import { invoiceItem, type ModuleInvoice } from '@/lib/modules/invoice-source'
import { firmVat } from '@/lib/service-orders/core'
import { addLine, deleteLine } from '@/lib/service-orders/server'
import { isDate, isUuid, num, str, todayLocal } from '@/lib/vehicle-history/core'
import { billLines, isBillable, isSettled, parseHours, type TimeEntry } from './core'

/**
 * Czas pracy na zleceniach – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

const COLS =
  'id, worker, work_date, hours, description, project_id, service_order_id, cost_rate, bill_rate, invoice_id, service_line_id'
const row = (r: unknown): TimeEntry => {
  const e = r as TimeEntry
  return {
    ...e,
    hours: Number(e.hours),
    cost_rate: e.cost_rate == null ? null : Number(e.cost_rate),
    bill_rate: e.bill_rate == null ? null : Number(e.bill_rate),
  }
}

const rate = (v: unknown) => {
  const n = num(v)
  return n !== null && n >= 0 && n <= 100_000 ? n : null
}

export interface Job {
  /** „p:<id projektu>” albo „z:<id zlecenia serwisowego>” */
  key: string
  name: string
  open: boolean
}

async function jobs(companyId: string): Promise<Job[]> {
  const modules = await getCompanyModules(companyId)
  const [projects, orders] = await Promise.all([
    allRows(db().from('projects').select('id, name, status').eq('company_id', companyId).order('name')),
    modules.service_orders
      ? allRows(
          db()
            .from('service_orders')
            .select('id, number, item_name, status')
            .eq('company_id', companyId)
            .order('received_on', { ascending: false }),
        )
      : Promise.resolve({ data: [], error: null }),
  ])
  return [
    ...(projects.data ?? []).map(p => ({
      key: `p:${p.id}`,
      name: p.name as string,
      open: p.status === 'active',
    })),
    ...(orders.data ?? []).map(o => ({
      key: `z:${o.id}`,
      name: `${o.number} ${o.item_name}`,
      open: o.status !== 'released' && o.status !== 'cancelled',
    })),
  ]
}

/** Osoby do podpowiedzi: z wcześniejszych wpisów (z ostatnimi stawkami) i z „Pracowników na budowach”. */
async function workers(companyId: string) {
  const [entries, site] = await Promise.all([
    db()
      .from('job_time_entries')
      .select('worker, cost_rate, bill_rate')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(1000),
    db().from('site_workers').select('name, hourly_rate').eq('company_id', companyId).eq('active', true).limit(500),
  ])
  const out = new Map<string, { name: string; cost_rate: number | null; bill_rate: number | null }>()
  for (const e of entries.data ?? [])
    if (!out.has(e.worker as string))
      out.set(e.worker as string, {
        name: e.worker as string,
        cost_rate: e.cost_rate == null ? null : Number(e.cost_rate),
        bill_rate: e.bill_rate == null ? null : Number(e.bill_rate),
      })
  for (const w of site.data ?? [])
    if (!out.has(w.name as string))
      out.set(w.name as string, {
        name: w.name as string,
        cost_rate: w.hourly_rate == null ? null : Number(w.hourly_rate),
        bill_rate: null,
      })
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/** Dane dla osoby, która nie może widzieć kosztu godziny (patrz canSeeCosts). */
const hideCost = <T extends { cost_rate: number | null }>(x: T, seesCosts: boolean): T =>
  seesCosts ? x : { ...x, cost_rate: null }

export async function listEntries(companyId: string, from: string, to: string, seesCosts: boolean) {
  const [entries, jobList, people] = await Promise.all([
    allRows(
      db()
        .from('job_time_entries')
        .select(COLS)
        .eq('company_id', companyId)
        .gte('work_date', from)
        .lte('work_date', to)
        .order('work_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ),
    jobs(companyId),
    workers(companyId),
  ])
  if (entries.error) return { error: entries.error.message }
  return {
    entries: (entries.data ?? []).map(e => hideCost(row(e), seesCosts)),
    jobs: jobList,
    workers: people.map(w => hideCost(w, seesCosts)),
    can_see_costs: seesCosts,
  }
}

/** Zlecenie albo projekt z klucza „p:…” / „z:…”; musi należeć do tej samej firmy. */
async function jobRef(companyId: string, key: unknown) {
  const [kind, id] = String(key ?? '').split(':')
  if (!isUuid(id) || (kind !== 'p' && kind !== 'z')) return { project_id: null, service_order_id: null }
  const { data } = await db()
    .from(kind === 'p' ? 'projects' : 'service_orders')
    .select('id')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  return { project_id: kind === 'p' ? id : null, service_order_id: kind === 'z' ? id : null }
}

async function input(
  companyId: string,
  b: Record<string, unknown>,
  seesCosts: boolean,
  before?: TimeEntry,
): Promise<R<Record<string, unknown>>> {
  const out: Record<string, unknown> = {}
  if ('worker' in b) {
    out.worker = str(b.worker, 120)
    if (!out.worker) return { error: 'Wpisz, kto pracował.' }
  }
  if ('hours' in b) {
    out.hours = parseHours(b.hours)
    if (!out.hours) return { error: 'Podaj czas od 0 do 24 godzin, np. 2,5 albo 2:30.' }
  }
  if (isDate(b.work_date)) out.work_date = b.work_date
  if ('description' in b) out.description = str(b.description, 1000)
  if (seesCosts) {
    if ('cost_rate' in b) out.cost_rate = rate(b.cost_rate)
  } else if (out.worker && out.worker !== before?.worker) {
    // Kto nie widzi kosztu, ten go nie wpisuje: nowy wpis albo zmiana osoby bierze ostatni znany koszt tej osoby
    out.cost_rate = (await workers(companyId)).find(w => w.name === out.worker)?.cost_rate ?? null
  }
  if ('bill_rate' in b) out.bill_rate = rate(b.bill_rate)
  if ('job' in b) {
    const ref = await jobRef(companyId, b.job)
    if (!ref) return { error: 'Nie znaleziono tego zlecenia albo projektu.' }
    Object.assign(out, ref)
  }
  return out
}

export async function createEntry(
  companyId: string,
  b: Record<string, unknown>,
  userId: string,
  seesCosts: boolean,
): Promise<R<TimeEntry>> {
  const f = await input(companyId, { worker: '', hours: '', ...b }, seesCosts)
  if ('error' in f) return f as { error: string }
  const { data, error } = await db()
    .from('job_time_entries')
    .insert({ work_date: todayLocal(), ...f, company_id: companyId, created_by: userId })
    .select(COLS)
    .single()
  return error ? { error: error.message } : hideCost(row(data), seesCosts)
}

const SETTLED = 'Te godziny są już rozliczone z klientem, więc nie można ich zmienić.'

async function getEntry(companyId: string, id: string): Promise<TimeEntry | null> {
  const { data } = await db()
    .from('job_time_entries')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? row(data) : null
}

export async function updateEntry(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
  seesCosts: boolean,
): Promise<R<TimeEntry>> {
  const e = await getEntry(companyId, id)
  if (!e) return { error: 'Nie znaleziono wpisu.' }
  if (isSettled(e)) return { error: SETTLED }
  const f = await input(companyId, b, seesCosts, e)
  if ('error' in f) return f as { error: string }
  if (!Object.keys(f).length) return hideCost(e, seesCosts)
  // Warunek także w zapisie: godziny mogą trafić na fakturę między sprawdzeniem a zmianą
  const { data, error } = await db()
    .from('job_time_entries')
    .update({ ...f, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
    .is('invoice_id', null)
    .is('service_line_id', null)
    .select(COLS)
    .maybeSingle()
  if (error) return { error: error.message }
  return data ? hideCost(row(data), seesCosts) : { error: SETTLED }
}

export async function deleteEntry(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const e = await getEntry(companyId, id)
  if (!e) return { error: 'Nie znaleziono wpisu.' }
  if (isSettled(e)) return { error: SETTLED }
  const { data, error } = await db()
    .from('job_time_entries')
    .delete()
    .eq('company_id', companyId)
    .eq('id', id)
    .is('invoice_id', null)
    .is('service_line_id', null)
    .select('id')
  if (error) return { error: error.message }
  return data.length ? { ok: true } : { error: SETTLED }
}

async function byIds(companyId: string, ids: string[]): Promise<R<TimeEntry[]>> {
  const { data, error } = await db()
    .from('job_time_entries')
    .select(COLS)
    .eq('company_id', companyId)
    .in('id', ids)
    .order('work_date')
  return error ? { error: error.message } : (data ?? []).map(row)
}

const companyVat = async (companyId: string) =>
  firmVat((await db().from('companies').select('vat_payer').eq('id', companyId).maybeSingle()).data?.vat_payer)

/** Faktura z godzin na projektach (godziny ze zlecenia serwisowego idą na jego kartę, a stamtąd na fakturę). */
export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<ModuleInvoice>> {
  const entries = await byIds(companyId, ids)
  if ('error' in entries) return entries
  if (!entries.length) return { error: 'Nie znaleziono godzin.' }
  if (entries.some(e => e.service_order_id))
    return { error: 'Godziny ze zlecenia serwisowego dopisz do karty zlecenia i wystaw fakturę z karty.' }
  const projectIds = [...new Set(entries.map(e => e.project_id).filter((x): x is string => !!x))]
  const { data: projects } = projectIds.length
    ? await db()
        .from('projects')
        .select('id, name, buyer_name, buyer_nip')
        .eq('company_id', companyId)
        .in('id', projectIds)
    : { data: [] }
  const byId = new Map((projects ?? []).map(p => [p.id as string, p]))
  const buyers = new Set((projects ?? []).map(p => p.buyer_nip || p.buyer_name || p.id))
  if (buyers.size > 1) return { error: 'Zaznaczone godziny są dla różnych klientów. Wybierz jednego klienta.' }
  const billable = entries.filter(isBillable)
  const buyer = projects?.[0]
  const days = billable.map(e => e.work_date)
  const vat = await companyVat(companyId)
  const pl = (d: string) => d.split('-').reverse().join('.')
  return {
    ids: billable.map(e => e.id),
    calc_from: 'net',
    buyer: {
      name: (buyer?.buyer_name as string | null) ?? '',
      nip: (buyer?.buyer_nip as string | null) ?? '',
      address: '',
      postal_code: '',
      city: '',
      email: '',
    },
    items: billLines(billable, e => (byId.get(e.project_id ?? '')?.name as string | undefined) ?? '').map(l =>
      invoiceItem(l.name, 'godz.', l.quantity, l.unit_price, vat),
    ),
    notes: days.length ? `Godziny pracy od ${pl(days[0])} do ${pl(days[days.length - 1])}` : '',
    already_invoiced: entries.filter(isSettled).length,
    project_id: projectIds.length === 1 ? projectIds[0] : undefined,
  }
}

export async function linkInvoice(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  const { error } = await db()
    .from('job_time_entries')
    .update({ invoice_id: invoiceId })
    .eq('company_id', companyId)
    .in('id', ids)
    .is('invoice_id', null)
    .is('service_line_id', null)
  if (error) throw new Error(error.message)
}

/** Nierozliczone godziny ze zlecenia serwisowego → pozycje robocizny na jego karcie (jedna na stawkę). */
export async function moveToServiceOrder(
  companyId: string,
  orderId: string,
  userId: string,
): Promise<R<{ added: number }>> {
  if (!isUuid(orderId)) return { error: 'Nie znaleziono zlecenia.' }
  const [{ data, error }, { data: order }] = await Promise.all([
    db()
      .from('job_time_entries')
      .select(COLS)
      .eq('company_id', companyId)
      .eq('service_order_id', orderId)
      .is('service_line_id', null)
      .is('invoice_id', null)
      .order('work_date')
      .limit(1000),
    db().from('service_orders').select('price_mode').eq('company_id', companyId).eq('id', orderId).maybeSingle(),
  ])
  if (error) return { error: error.message }
  if (!order) return { error: 'Nie znaleziono zlecenia.' }
  const entries = (data ?? []).map(row).filter(isBillable)
  if (!entries.length) return { error: 'Na tym zleceniu nie ma godzin ze stawką dla klienta do dopisania.' }
  const rates = [...new Set(entries.map(e => e.bill_rate!))]
  const vat = await companyVat(companyId)
  for (const r of rates) {
    const group = entries.filter(e => e.bill_rate === r)
    const what = [...new Set(group.map(e => e.description).filter(Boolean))].join(', ')
    const line = await addLine(
      companyId,
      orderId,
      {
        kind: 'labor',
        name: what ? `Robocizna: ${what}`.slice(0, 300) : 'Robocizna',
        qty: group.reduce((s, e) => s + e.hours, 0),
        // Stawka w ewidencji jest netto, a karta zlecenia może liczyć ceny brutto
        unit_price: order.price_mode === 'gross' && Number(vat) > 0 ? Math.round(r * (100 + Number(vat))) / 100 : r,
        vat_rate: vat,
      },
      userId,
    )
    if ('error' in line) return line
    // Wpisy bierze tylko pierwsze z równoczesnych żądań. Drugie usuwa swoją pozycję (baza sama zwalnia wtedy wpisy).
    const { data: taken, error: e } = await db()
      .from('job_time_entries')
      .update({ service_line_id: line.id })
      .eq('company_id', companyId)
      .in(
        'id',
        group.map(g => g.id),
      )
      .is('service_line_id', null)
      .is('invoice_id', null)
      .select('id')
    if (e || taken?.length !== group.length) {
      const undone = await deleteLine(companyId, line.id)
      if ('error' in undone) return undone
      return {
        error: e?.message ?? 'Te godziny ktoś właśnie dopisał do karty. Odśwież stronę i sprawdź kartę zlecenia.',
      }
    }
  }
  return { added: rates.length }
}
