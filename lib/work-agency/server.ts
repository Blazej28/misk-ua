import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { birthDateFromPesel } from '@/lib/hr/pesel'
import { minHourlyRate } from '@/lib/hr/attendance/bill'
import { countryByCode, stayByKey } from '@/lib/hr/legalization/data'
import type { ModuleReminder } from '@/lib/modules/reminders'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { round2 } from '@/lib/utils'
import { isDate, isUuid, num, str, todayLocal } from '@/lib/vehicle-history/core'
import {
  agencyReminders,
  foreignerCheck,
  hiringBlocked,
  isForeignerMode,
  isOrderStatus,
  isService,
  isStage,
  isVia,
  NO_SETTINGS,
  clashes,
  placementToEnd,
  takesWorkers,
  agencyPeople,
  type AgencyData,
  type AgencySettings,
  type AgencyWorker,
  type Candidate,
  type Order,
  type Placement,
} from './core'
import { loadDocs, loadProjects } from './projects-server'
import { agencyKey, agencyOfProject, companyAgencies, ofAgency, type Agency } from './scope'

/**
 * Agencja pracy – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API. Zatrudniona osoba trafia do kartoteki Kadr
 * (attendance_workers); PESEL i dokumenty są tylko tam.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }
type Body = Record<string, unknown>

const SETTINGS_COLS = 'kraz_number, kraz_date, foreigners_from, foreigners_mode, report_year, project_id'
const CANDIDATE_COLS =
  'id, company_id, name, phone, email, contact_via, citizenship, stay_basis, stay_valid_until, job, city, available_from, stage, source, consent_on, order_id, worker_id, notes, created_at, updated_at'
const ORDER_COLS =
  'id, company_id, client_name, client_nip, contact_name, phone, email, service, job, city, headcount, start_date, end_date, worker_rate, client_rate, terms_on, project_id, agency_id, employer_pct, extra_cost, status, notes'
const PLACEMENT_COLS = 'id, company_id, order_id, worker_id, start_date, end_date'
const WORKER_COLS =
  'id, first_name, last_name, phone, active, citizenship, stay_basis, stay_valid_until, work_basis, work_valid_until, medical_exam_valid_until, contract_end, contract_sign_status'

const orderRow = (r: unknown): Order => {
  const o = r as Order
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return {
    ...o,
    worker_rate: n(o.worker_rate),
    client_rate: n(o.client_rate),
    employer_pct: n(o.employer_pct),
    extra_cost: n(o.extra_cost),
  }
}
const now = () => new Date().toISOString()

async function settingsOf(companyId: string): Promise<R<AgencySettings>> {
  const { data, error } = await db()
    .from('agency_settings')
    .select(SETTINGS_COLS)
    .eq('company_id', companyId)
    .maybeSingle()
  return error ? { error: error.message } : ((data as unknown as AgencySettings | null) ?? NO_SETTINGS)
}

/** `only`: osoba tylko od agencji dostaje ludzi i projekty agencji, a nie całej firmy, która ją prowadzi. */
export async function loadAgency(
  companyId: string,
  agency: Agency,
  /** Agencje, które ta osoba może otworzyć */
  permitted: Agency[],
  only = false,
  /** Bez dostępu do Kadr: tylko pracownicy agencji, a nie cała kartoteka firmy */
  allWorkers = !only,
): Promise<R<AgencyData>> {
  const own = (table: string, cols: string) => db().from(table).select(cols).eq('company_id', companyId)
  const all_agencies = await companyAgencies(companyId)
  const others = all_agencies.filter(a => a.id !== agency.id)
  const settings = await settingsOf(companyId)
  if ('error' in settings) return settings
  const [candidates, orders, placements, workers, files, projects, sites, company, submitted, mains] =
    await Promise.all([
      allRows(
        ofAgency(own('agency_candidates', `${CANDIDATE_COLS}, created_by`), agency).order('created_at', {
          ascending: false,
        }),
      ),
      allRows(own('agency_orders', ORDER_COLS).order('created_at', { ascending: false })),
      allRows(own('agency_placements', PLACEMENT_COLS).order('start_date', { ascending: false })),
      allRows(own('attendance_workers', WORKER_COLS).is('archived_at', null).order('last_name')),
      allRows(own('attendance_worker_documents', 'id, worker_id').is('replaced_by', null).order('id')),
      loadProjects(
        companyId,
        agency,
        others.map(a => a.main),
        only,
      ),
      db().from('agency_sites').select('agency_id, name, updated_at').eq('company_id', companyId),
      db().from('companies').select('name').eq('id', companyId).maybeSingle(),
      db().from('agency_timesheets').select('order_id').eq('company_id', companyId).eq('status', 'submitted'),
      rowsIn(
        all_agencies.flatMap(a => (a.main ? [a.main] : [])),
        part => db().from('projects').select('id, name').eq('company_id', companyId).in('id', part),
      ),
    ])
  if ('error' in projects) return projects
  const e =
    candidates.error ??
    orders.error ??
    placements.error ??
    workers.error ??
    files.error ??
    sites.error ??
    company.error ??
    submitted.error ??
    mains.error
  if (e) return { error: e.message }
  const main = projects.projects.find(p => p.id === agency.main)
  // Skierowania i godziny należą do agencji przez swoje zamówienie
  const every = (orders.data ?? []).map(orderRow)
  const mine = every.filter(o => (o.agency_id ?? null) === agency.id)
  const ids = new Set(mine.map(o => o.id))
  const moves = (placements.data ?? []) as unknown as Placement[]
  const people = (candidates.data ?? []) as unknown as (Omit<Candidate, 'added_by'> & { created_by: string | null })[]
  const [docs, authors, logo] = await Promise.all([
    loadDocs(
      companyId,
      projects.projects.filter(p => main && (p.id === main.id || p.parent_id === main.id)).map(p => p.id),
      mine,
      !only && !agency.id,
    ),
    rowsIn([...new Set(people.flatMap(c => (c.created_by ? [c.created_by] : [])))], part =>
      db().from('users').select('id, name').in('id', part),
    ),
    ofAgency(db().from('agency_sites').select('company_id').eq('company_id', companyId), agency)
      .not('logo_data', 'is', null)
      .maybeSingle(),
  ])
  if ('error' in docs) return docs
  const names = new Map(((authors.data ?? []) as { id: string; name: string }[]).map(u => [u.id, u.name]))
  const count = new Map<string, number>()
  for (const d of (files.data ?? []) as unknown as { worker_id: string }[])
    count.set(d.worker_id, (count.get(d.worker_id) ?? 0) + 1)
  const legal = (company.data as { name?: string } | null)?.name ?? ''
  const site_rows = (sites.data ?? []) as { agency_id: string | null; name: string; updated_at: string }[]
  const site_row = site_rows.find(x => x.agency_id === agency.id)
  const main_names = new Map(((mains.data ?? []) as { id: string; name: string }[]).map(p => [p.id, p.name]))
  const nameOf = (a: Agency) =>
    site_rows.find(x => x.agency_id === a.id)?.name || main_names.get(a.main ?? '') || legal || 'Agencja pracy'
  const all: AgencyData = {
    settings: { ...settings, project_id: agency.main },
    candidates: people.map(({ created_by, ...c }) => ({ ...c, added_by: names.get(created_by ?? '') ?? null })),
    orders: mine,
    placements: moves.filter(p => ids.has(p.order_id)),
    workers: ((workers.data ?? []) as unknown as Omit<AgencyWorker, 'documents'>[]).map(w => ({
      ...w,
      documents: count.get(w.id) ?? 0,
    })),
    projects: projects.projects,
    documents: docs.documents.map(({ path: _path, ...d }) => d),
    brand: {
      name: nameOf(agency),
      company: legal,
      logo: logo.data && site_row ? String(Date.parse(site_row.updated_at)) : null,
    },
    only,
    role: null,
    submitted: (submitted.data ?? []).filter(x => ids.has(x.order_id as string)).length,
    agency: agencyKey(agency),
    agencies: permitted.map(a => ({ key: agencyKey(a), name: nameOf(a) })),
    rest: !others.length
      ? { orders: [], placements: [] }
      : only
        ? null
        : {
            orders: every
              .filter(o => !ids.has(o.id))
              .map(({ id, client_name, client_nip, service }) => ({ id, client_name, client_nip, service })),
            placements: moves.filter(p => !ids.has(p.order_id)),
          },
  }
  return allWorkers ? all : { ...all, workers: agencyPeople(all) }
}

/* ---------- ustawienia ---------- */

const DATE_ERROR = 'Sprawdź daty.'
/** Pole daty: puste = null, zła data = undefined. */
const date = (v: unknown): string | null | undefined => (v == null || v === '' ? null : isDate(v) ? v : undefined)

export async function saveSettings(companyId: string, b: Body, userId: string): Promise<R<AgencySettings>> {
  const old = await settingsOf(companyId)
  if ('error' in old) return old
  const next: AgencySettings = { ...old }
  if ('kraz_number' in b) next.kraz_number = str(b.kraz_number, 40)
  for (const k of ['kraz_date', 'foreigners_from'] as const)
    if (k in b) {
      const d = date(b[k])
      if (d === undefined) return { error: DATE_ERROR }
      next[k] = d
    }
  if ('project_id' in b) {
    if (b.project_id && !(await inCompany('projects', companyId, b.project_id)))
      return { error: 'Nie znaleziono projektu.' }
    if (b.project_id && (await agencyOfProject(companyId, b.project_id, (await companyAgencies(companyId)).slice(1))))
      return { error: 'Ten projekt należy do innej agencji.' }
    next.project_id = b.project_id ? String(b.project_id) : null
  }
  if (next.kraz_date && next.kraz_date > todayLocal())
    return { error: 'Data wpisu do KRAZ nie może być w przyszłości.' }
  if (next.foreigners_from && !next.kraz_date) return { error: 'Najpierw wpisz datę wpisu do KRAZ.' }
  if (next.foreigners_from && next.foreigners_from < next.kraz_date!)
    return { error: 'Wpis nie mógł objąć cudzoziemców przed datą wpisu do KRAZ.' }
  if ('foreigners_mode' in b) {
    if (!isForeignerMode(b.foreigners_mode)) return { error: 'Wybierz, co program ma robić przy cudzoziemcach.' }
    next.foreigners_mode = b.foreigners_mode
  }
  if ('report_year' in b) {
    const y = b.report_year === null ? null : Number(b.report_year)
    if (y !== null && (!Number.isInteger(y) || y < 2000 || y >= Number(todayLocal().slice(0, 4))))
      return { error: 'Informację składa się za zakończony rok.' }
    next.report_year = y
  }
  const { error } = await db()
    .from('agency_settings')
    .upsert({ company_id: companyId, ...next, updated_by: userId, updated_at: now() }, { onConflict: 'company_id' })
  return error ? { error: error.message } : next
}

/* ---------- kandydaci ---------- */

async function inCompany(table: string, companyId: string, id: unknown): Promise<boolean> {
  if (!isUuid(id)) return false
  const { data } = await db().from(table).select('id').eq('company_id', companyId).eq('id', id).maybeSingle()
  return !!data
}

/** Zamówienie tej agencji (kandydata i ogłoszenia nie łączymy z zamówieniem innej). */
export async function orderIn(companyId: string, agency: Agency, id: unknown): Promise<boolean> {
  if (!isUuid(id)) return false
  const { data } = await ofAgency(
    db().from('agency_orders').select('id').eq('company_id', companyId).eq('id', id),
    agency,
  ).maybeSingle()
  return !!data
}

async function candidateFields(
  companyId: string,
  agency: Agency,
  b: Body,
): Promise<{ error: string } | { fields: Body }> {
  const f: Body = {}
  if ('name' in b) {
    f.name = str(b.name, 200)
    if (!f.name) return { error: 'Wpisz imię i nazwisko.' }
  }
  for (const [k, max] of [
    ['phone', 40],
    ['email', 200],
    ['job', 200],
    ['city', 120],
    ['source', 120],
    ['notes', 2000],
  ] as const)
    if (k in b) f[k] = str(b[k], max)
  if ('contact_via' in b) f.contact_via = isVia(b.contact_via) ? b.contact_via : null
  if ('citizenship' in b) {
    const c = str(b.citizenship, 2)
    if (c && c !== 'UA' && !countryByCode(c)) return { error: 'Wybierz obywatelstwo z listy.' }
    f.citizenship = c
  }
  if ('stay_basis' in b) f.stay_basis = stayByKey(str(b.stay_basis, 40))?.key ?? null
  for (const k of ['stay_valid_until', 'available_from', 'consent_on'] as const)
    if (k in b) {
      const d = date(b[k])
      if (d === undefined) return { error: DATE_ERROR }
      f[k] = d
    }
  if ('stage' in b) {
    if (!isStage(b.stage)) return { error: 'Wybierz etap.' }
    f.stage = b.stage
  }
  if ('order_id' in b) {
    if (b.order_id && !(await orderIn(companyId, agency, b.order_id))) return { error: 'Nie znaleziono zamówienia.' }
    f.order_id = b.order_id || null
  }
  return { fields: f }
}

async function getCandidate(companyId: string, id: string): Promise<Candidate | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('agency_candidates')
    .select(CANDIDATE_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data as unknown as Candidate | null
}

export async function saveCandidate(
  companyId: string,
  agency: Agency,
  b: Body,
  userId: string,
  id?: string,
): Promise<R<Candidate>> {
  const old = id ? await getCandidate(companyId, id) : null
  if (id && !old) return { error: 'Nie znaleziono kandydata.' }
  const r = await candidateFields(companyId, agency, id ? b : { name: null, ...b })
  if ('error' in r) return r
  // „Zatrudniony” ustawia tylko przeniesienie do Kadr; po nim etapu już się nie cofa
  if (old?.worker_id) delete r.fields.stage
  else if (r.fields.stage === 'hired') return { error: 'Użyj przycisku „Zatrudnij”, żeby przenieść osobę do Kadr.' }
  const q = id
    ? db()
        .from('agency_candidates')
        .update({ ...r.fields, updated_at: now() })
        .eq('company_id', companyId)
        .eq('id', id)
    : db()
        .from('agency_candidates')
        .insert({ ...r.fields, agency_id: agency.id, company_id: companyId, created_by: userId })
  const { data, error } = await q.select(CANDIDATE_COLS).single()
  return error ? { error: error.message } : (data as unknown as Candidate)
}

export async function deleteCandidate(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('agency_candidates').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/**
 * „Zatrudnij”: kandydat trafia do kartoteki Kadr, a z zamówieniem także do przydziałów.
 * Umowę przygotowuje się potem w Kadrach z szablonu (osoba jest już na liście).
 */
export async function hireCandidate(
  companyId: string,
  agency: Agency,
  id: string,
  b: Body,
  userId: string,
): Promise<R<{ worker_id: string }>> {
  const c = await getCandidate(companyId, id)
  if (!c) return { error: 'Nie znaleziono kandydata.' }
  if (c.worker_id) return { error: 'Ta osoba jest już w Kadrach.' }
  const settings = await settingsOf(companyId)
  if ('error' in settings) return settings
  const check = foreignerCheck(c, settings, todayLocal())
  if (hiringBlocked(check, settings)) return { error: check.text }
  const first_name = str(b.first_name, 100)
  const last_name = str(b.last_name, 100)
  if (!first_name || !last_name) return { error: 'Wpisz imię i nazwisko.' }
  const start = date(b.start_date)
  const end = date(b.end_date)
  if (!start || end === undefined) return { error: 'Wpisz datę rozpoczęcia pracy.' }
  if (end && end < start) return { error: 'Koniec pracy nie może być przed początkiem.' }
  const pesel = str(b.pesel, 11)
  if (pesel && !/^\d{11}$/.test(pesel)) return { error: 'PESEL ma 11 cyfr.' }
  const contract_type = b.contract_type === 'employment_contract' ? 'employment_contract' : 'civil_law'
  const rate = b.hourly_rate == null || b.hourly_rate === '' ? minHourlyRate() : num(b.hourly_rate)
  if (rate === null || rate < 0 || rate > 10_000) return { error: 'Sprawdź stawkę godzinową.' }
  if (b.order_id) {
    const o = await getOrder(companyId, String(b.order_id))
    if (!o || (o.agency_id ?? null) !== agency.id) return { error: 'Nie znaleziono zamówienia.' }
    if (!takesWorkers(o)) return { error: 'Przy rekrutacji pracownika zatrudnia klient, a nie agencja.' }
  }

  const { data, error } = await db()
    .from('attendance_workers')
    .insert({
      company_id: companyId,
      created_by: userId,
      first_name,
      last_name,
      pesel,
      birth_date: birthDateFromPesel(pesel),
      phone: c.phone?.slice(0, 30) ?? null,
      position: str(b.position, 100),
      contract_type,
      contract_start: start,
      contract_end: end,
      hourly_rate: round2(rate),
      citizenship: c.citizenship,
      stay_basis: c.stay_basis,
      stay_valid_until: c.stay_valid_until,
    })
    .select('id')
    .single()
  if (error) return { error: error.message }
  const worker_id = (data as { id: string }).id
  const undo = () => db().from('attendance_workers').delete().eq('company_id', companyId).eq('id', worker_id)
  // Dwa kliknięcia naraz: osobę przenosi tylko pierwsze
  const { data: marked, error: e } = await db()
    .from('agency_candidates')
    .update({ worker_id, stage: 'hired', order_id: b.order_id || c.order_id, updated_at: now() })
    .eq('company_id', companyId)
    .eq('id', id)
    .is('worker_id', null)
    .select('id')
  if (e || !marked?.length) {
    await undo()
    return { error: e?.message ?? 'Ta osoba jest już w Kadrach.' }
  }
  if (b.order_id) {
    const p = await savePlacement(
      companyId,
      agency,
      { order_id: b.order_id, worker_id, start_date: start, end_date: end },
      userId,
    )
    if ('error' in p) {
      await db()
        .from('agency_candidates')
        .update({ worker_id: null, stage: c.stage, order_id: c.order_id })
        .eq('company_id', companyId)
        .eq('id', id)
      await undo()
      return p
    }
  }
  return { worker_id }
}

/* ---------- zamówienia ---------- */

async function getOrder(companyId: string, id: string): Promise<Order | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('agency_orders')
    .select(ORDER_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? orderRow(data) : null
}

function orderFields(b: Body): { error: string } | { fields: Body } {
  const f: Body = {}
  for (const [k, max] of [
    ['client_name', 200],
    ['job', 200],
    ['contact_name', 200],
    ['phone', 40],
    ['email', 200],
    ['city', 200],
    ['notes', 2000],
  ] as const)
    if (k in b) f[k] = str(b[k], max)
  if ('client_name' in b && !f.client_name) return { error: 'Wpisz nazwę firmy.' }
  if ('job' in b && !f.job) return { error: 'Wpisz stanowisko albo rodzaj pracy.' }
  if ('client_nip' in b) {
    const nip = String(b.client_nip ?? '').replace(/[\s-]/g, '')
    if (nip && !hasTaxIdLength(nip)) return { error: 'Код ЄДРПОУ має 8 цифр, РНОКПП – 10, ІПН – 12.' }
    f.client_nip = nip || null
  }
  if ('service' in b) {
    if (!isService(b.service)) return { error: 'Wybierz rodzaj usługi.' }
    f.service = b.service
  }
  if ('status' in b) {
    if (!isOrderStatus(b.status)) return { error: 'Wybierz status.' }
    f.status = b.status
  }
  if ('headcount' in b) {
    const n = Number(b.headcount)
    if (!Number.isInteger(n) || n < 1 || n > 9999) return { error: 'Liczba osób to liczba całkowita od 1.' }
    f.headcount = n
  }
  if ('employer_pct' in b) {
    const empty = b.employer_pct == null || b.employer_pct === ''
    const n = empty ? null : num(b.employer_pct)
    if (!empty && (n === null || n < 0 || n > 100)) return { error: 'Składki pracodawcy to procent od 0 do 100.' }
    f.employer_pct = n === null ? null : round2(n)
  }
  for (const k of ['worker_rate', 'client_rate', 'extra_cost'] as const)
    if (k in b) {
      const empty = b[k] == null || b[k] === ''
      const n = empty ? null : num(b[k])
      if (!empty && (n === null || n < 0 || n > 100_000)) return { error: 'Sprawdź stawki.' }
      f[k] = n === null ? null : round2(n)
    }
  for (const k of ['start_date', 'end_date', 'terms_on'] as const)
    if (k in b) {
      const d = date(b[k])
      if (d === undefined) return { error: DATE_ERROR }
      f[k] = d
    }
  if (f.start_date && f.end_date && String(f.end_date) < String(f.start_date))
    return { error: 'Koniec pracy nie może być przed początkiem.' }
  return { fields: f }
}

export async function saveOrder(
  companyId: string,
  agency: Agency,
  b: Body,
  userId: string,
  id?: string,
): Promise<R<Order>> {
  const r = orderFields(id ? b : { client_name: null, job: null, ...b })
  if ('error' in r) return r
  if ('project_id' in b) {
    if (b.project_id && !(await inCompany('projects', companyId, b.project_id)))
      return { error: 'Nie znaleziono miejsca pracy.' }
    r.fields.project_id = b.project_id || null
  }
  const q = id
    ? db()
        .from('agency_orders')
        .update({ ...r.fields, updated_at: now() })
        .eq('company_id', companyId)
        .eq('id', id)
    : db()
        .from('agency_orders')
        .insert({ ...r.fields, agency_id: agency.id, company_id: companyId, created_by: userId })
  const { data, error } = await q.select(ORDER_COLS).single()
  return error ? { error: error.message } : orderRow(data)
}

/** Zamówienia o podanych identyfikatorach (tylko tej firmy). */
export async function agencyOrders(companyId: string, ids: string[]): Promise<R<{ orders: Order[] }>> {
  const { data, error } = await db().from('agency_orders').select(ORDER_COLS).eq('company_id', companyId).in('id', ids)
  return error ? { error: error.message } : { orders: (data ?? []).map(orderRow) }
}

export async function deleteOrder(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { count, error } = await db()
    .from('agency_placements')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('order_id', id)
  if (error) return { error: error.message }
  if (count) return { error: 'Do tego zamówienia skierowano pracowników. Zmień status na „Zakończone”.' }
  const { error: e } = await db().from('agency_orders').delete().eq('company_id', companyId).eq('id', id)
  if (e?.code === '23503') return { error: 'Do tego zamówienia są wpisane godziny. Zmień status na „Zakończone”.' }
  return e ? { error: e.message } : { ok: true }
}

/* ---------- przydziały ---------- */

const plDay = (d: string) => d.split('-').reverse().join('.')
const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/**
 * Nowe skierowanie albo zmiana dat. Jedna osoba pracuje w jednym czasie w jednym miejscu; `move: true` („Przenieś”)
 * kończy obecne skierowanie dzień przed początkiem nowego, a stare zostaje w historii.
 */
export async function savePlacement(
  companyId: string,
  agency: Agency,
  b: Body,
  userId: string,
  id?: string,
): Promise<R<Placement>> {
  const f: Body = {}
  let old: Placement | null = null
  if (id) {
    const { data } = await db()
      .from('agency_placements')
      .select(PLACEMENT_COLS)
      .eq('company_id', companyId)
      .eq('id', id)
      .maybeSingle()
    old = data as unknown as Placement | null
    if (!old) return { error: 'Nie znaleziono skierowania.' }
  }
  if (!id) {
    const o = await getOrder(companyId, String(b.order_id ?? ''))
    if (!o || (o.agency_id ?? null) !== agency.id) return { error: 'Wybierz zamówienie.' }
    if (!takesWorkers(o)) return { error: 'Przy rekrutacji pracownika zatrudnia klient, a nie agencja.' }
    if (!(await inCompany('attendance_workers', companyId, b.worker_id))) return { error: 'Wybierz pracownika.' }
    Object.assign(f, { order_id: o.id, worker_id: b.worker_id, company_id: companyId, created_by: userId })
  }
  for (const k of ['start_date', 'end_date'] as const)
    if (k in b || !id) {
      const d = date(b[k])
      if (d === undefined || (k === 'start_date' && !d)) return { error: 'Wpisz datę rozpoczęcia pracy.' }
      f[k] = d
    }
  const next = { ...old, ...f } as unknown as Placement
  if (next.end_date && next.end_date < next.start_date) return { error: 'Koniec pracy nie może być przed początkiem.' }
  let ended: Placement | null = null
  // Skrócenie zapisanego skierowania zawsze wolno (tak naprawia się nakładanie)
  const shorter =
    old && next.start_date >= old.start_date && next.end_date && (!old.end_date || next.end_date <= old.end_date)
  if (!shorter) {
    const { data, error } = await db()
      .from('agency_placements')
      .select(PLACEMENT_COLS)
      .eq('company_id', companyId)
      .eq('worker_id', next.worker_id)
    if (error) return { error: error.message }
    const mine = (data ?? []) as unknown as Placement[]
    if (b.move === true && !id) ended = placementToEnd(mine, next.worker_id, next.start_date)
    // „Przenieś” nie kończy pracy w innej agencji firmy: to decyzja osoby, która ją prowadzi
    if (ended && ((await getOrder(companyId, ended.order_id))?.agency_id ?? null) !== agency.id) ended = null
    const clash = clashes(mine, next.worker_id, next, id).find(p => p.id !== ended?.id)
    if (clash) {
      const o = await getOrder(companyId, clash.order_id)
      return {
        error: `Ta osoba ma już w tym czasie pracę${!o ? '' : (o.agency_id ?? null) === agency.id ? `: ${o.client_name}, ${o.job}` : ' w innej agencji firmy'} (od ${plDay(clash.start_date)}${clash.end_date ? ` do ${plDay(clash.end_date)}` : ''}). Zmień daty albo użyj „Przenieś” na tablicy „Gdzie kto pracuje”.`,
      }
    }
  }
  const setEnd = (end_date: string | null) =>
    db()
      .from('agency_placements')
      .update({ end_date, updated_at: now() })
      .eq('company_id', companyId)
      .eq('id', ended!.id)
  if (ended) {
    const { error } = await setEnd(dayBefore(next.start_date))
    if (error) return { error: error.message }
  }
  const q = id
    ? db()
        .from('agency_placements')
        .update({ ...f, updated_at: now() })
        .eq('company_id', companyId)
        .eq('id', id)
    : db().from('agency_placements').insert(f)
  const { data, error } = await q.select(PLACEMENT_COLS).single()
  if (error) {
    if (ended) await setEnd(ended.end_date)
    return { error: error.message }
  }
  return data as unknown as Placement
}

export async function deletePlacement(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('agency_placements').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- przypomnienia ---------- */

/** Codzienny cron: limit 18 miesięcy i informacja roczna dla marszałka. */
export async function agencyDueReminders(today: string): Promise<ModuleReminder[]> {
  const [placements, settings] = await Promise.all([
    allRows(db().from('agency_placements').select(PLACEMENT_COLS).order('id')),
    allRows(db().from('agency_settings').select(`company_id, ${SETTINGS_COLS}`).order('company_id'), {
      key: 'company_id',
    }),
  ])
  const e = placements.error ?? settings.error
  if (e) throw new Error(e.message)
  const rows = (placements.data ?? []) as unknown as Placement[]
  const marks = (settings.data ?? []) as unknown as (AgencySettings & { company_id: string })[]
  const out: ModuleReminder[] = []
  for (const company_id of new Set([...rows, ...marks].map(r => r.company_id))) {
    const [orders, workers] = await Promise.all([
      allRows(db().from('agency_orders').select(ORDER_COLS).eq('company_id', company_id).order('id')),
      allRows(db().from('attendance_workers').select(WORKER_COLS).eq('company_id', company_id).order('id')),
    ])
    const err = orders.error ?? workers.error
    if (err) throw new Error(err.message)
    const d = {
      settings: marks.find(m => m.company_id === company_id) ?? NO_SETTINGS,
      placements: rows.filter(p => p.company_id === company_id),
      orders: (orders.data ?? []).map(orderRow),
      workers: ((workers.data ?? []) as unknown as Omit<AgencyWorker, 'documents'>[]).map(w => ({
        ...w,
        documents: 0,
      })),
    }
    out.push(
      ...agencyReminders(d, company_id, today).map(r => ({
        ...r,
        company_id,
        link: '/agencja-pracy?tab=obowiazki',
      })),
    )
  }
  return out
}
