import { insertDocuments } from '@/lib/documents/store'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleFlags } from '@/lib/modules'
import { phoneVariants, normalizePhone } from '@/lib/phone'
import { laborCost, todayWarsaw, type EntryKind, type ProjectRef, type WorkerKind } from './core'
import { rowsIn, allRows } from '@/lib/supabase/fetch-all'

/**
 * Pracownicy na budowach – baza: pracownicy, przypisania do budów, dziennik budowy.
 * Wszystkie zapytania idą kluczem serwisowym; dostęp sprawdzają trasy API (członek firmy z modułem).
 */

export interface SiteWorker {
  id: string
  company_id: string
  name: string
  phone: string
  kind: WorkerKind
  hourly_rate: number | null
  employee_id: string | null
  note: string | null
  active: boolean
  welcomed_at: string | null
  created_at: string
}

export interface SiteEntryFile {
  path: string
  url: string
  mime: string
  name: string
}

export interface SiteEntry {
  id: string
  company_id: string
  worker_id: string
  project_id: string | null
  work_date: string
  kind: EntryKind
  hours: number | null
  description: string | null
  files: SiteEntryFile[]
  amount: number | null
  counterparty: string | null
  status: string
  cost_amount: number | null
  document_id: string | null
  moved_at: string | null
  raw_text: string | null
  created_at: string
  /** Zdjęcie trafiło do projektu samo (pracownik przypisany tylko do niego) – migracja 449 */
  project_auto?: boolean
}

export const WORKER_COLUMNS =
  'id, company_id, name, phone, kind, hourly_rate, employee_id, note, active, welcomed_at, created_at'
export const ENTRY_COLUMNS =
  'id, company_id, worker_id, project_id, work_date, kind, hours, description, files, amount, counterparty, status, cost_amount, document_id, moved_at, raw_text, created_at'

/** Komunikat dla brakujących tabel (przed uruchomieniem migracji 099). */
export function siteDbError(message: string): string {
  return /relation .* does not exist|Could not find the table|schema cache/i.test(message)
    ? 'Brak tabel modułu „Pracownicy na budowach”. Uruchom w Supabase skrypt scripts/099-pracownicy-na-budowach.sql.'
    : message
}

// WhatsApp: kim jest numer

export interface WorkerMembership {
  worker: SiteWorker
  company: { id: string; name: string; nip: string | null }
  projects: ProjectRef[]
  /** Budowy, do których pracownik jest teraz przypisany */
  assignedIds: string[]
}

/** Aktywne wpisy pracownika z tym numerem w firmach, które mają włączony moduł. */
export async function workerMemberships(phone: string): Promise<WorkerMembership[]> {
  const e164 = normalizePhone(phone)
  if (!e164) return []
  const supabase = createServiceRoleClient()
  const { data: workers, error } = await supabase
    .from('site_workers')
    .select(WORKER_COLUMNS)
    .in('phone', phoneVariants(e164))
    .eq('active', true)
  if (error || !workers?.length) return []
  const companyIds = [...new Set(workers.map(w => w.company_id as string))]
  const { data: companies } = await supabase
    .from('companies')
    .select('id, name, nip, disabled_modules, deleted_at')
    .in('id', companyIds)
  const okCompanies = (companies ?? []).filter(
    c => !c.deleted_at && moduleFlags(c.disabled_modules as string[] | null).site_workers,
  )
  if (!okCompanies.length) return []
  const okIds = okCompanies.map(c => c.id as string)
  const ws = (workers as SiteWorker[]).filter(w => okIds.includes(w.company_id))
  const [{ data: projects }, { data: assigns }] = await Promise.all([
    supabase.from('projects').select('id, name, company_id').in('company_id', okIds).eq('status', 'active'),
    supabase
      .from('site_worker_assignments')
      .select('worker_id, project_id')
      .in(
        'worker_id',
        ws.map(w => w.id),
      )
      .is('date_to', null),
  ])
  return ws.map(w => {
    const c = okCompanies.find(x => x.id === w.company_id)!
    return {
      worker: w,
      company: { id: c.id as string, name: c.name as string, nip: (c.nip as string | null) ?? null },
      projects: (projects ?? [])
        .filter(p => p.company_id === w.company_id)
        .map(p => ({ id: p.id as string, name: p.name as string })),
      assignedIds: (assigns ?? []).filter(a => a.worker_id === w.id).map(a => a.project_id as string),
    }
  })
}

/** Firma, do której ostatnio pisał ten pracownik (gdy numer jest w kilku firmach). */
export async function lastWorkerCompany(workerIds: string[]): Promise<string | null> {
  if (!workerIds.length) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('site_work_entries')
    .select('company_id')
    .in('worker_id', workerIds)
    .order('created_at', { ascending: false })
    .limit(1)
  return (data?.[0]?.company_id as string | undefined) ?? null
}

export async function insertEntry(
  row: Partial<SiteEntry> & {
    company_id: string
    worker_id: string
    kind: EntryKind
    whatsapp_message_id?: string | null
  },
) {
  const supabase = createServiceRoleClient()
  let { data, error } = await supabase.from('site_work_entries').insert(row).select(ENTRY_COLUMNS).single()
  // Przed migracją 449 (brak kolumny project_auto) – zapis bez niej
  if (error && 'project_auto' in row && missingColumn(error, 'project_auto')) {
    const { project_auto: _auto, ...rest } = row
    ;({ data, error } = await supabase.from('site_work_entries').insert(rest).select(ENTRY_COLUMNS).single())
  }
  if (error) throw new Error(siteDbError(error.message))
  return data as SiteEntry
}

/** Brak kolumny (migracja jeszcze nie weszła). */
export function missingColumn(e: { message?: string; code?: string } | null, column: string): boolean {
  if (!e) return false
  const msg = e.message ?? ''
  return (
    (e.code === '42703' || e.code === 'PGRST204' || /does not exist|Could not find/i.test(msg)) && msg.includes(column)
  )
}

/**
 * Wpisy pracownika z ostatnich 2 godzin do przypięcia odpowiedzią samą nazwą budowy: bez budowy
 * albo przypięte same do jedynego projektu pracownika (project_auto).
 */
export async function recentUnassigned(workerId: string): Promise<SiteEntry[]> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 2 * 3600_000).toISOString()
  const q = () =>
    supabase
      .from('site_work_entries')
      .select(ENTRY_COLUMNS)
      .eq('worker_id', workerId)
      .eq('status', 'new')
      .gte('created_at', since)
  const withAuto = await q().or('project_id.is.null,project_auto.eq.true')
  if (!withAuto.error) return (withAuto.data ?? []) as SiteEntry[]
  const { data } = await q().is('project_id', null)
  return (data ?? []) as SiteEntry[]
}

export async function assignEntries(ids: string[], projectId: string) {
  if (!ids.length) return
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('site_work_entries')
    .update({ project_id: projectId, project_auto: false, updated_at: now })
    .in('id', ids)
  if (error && missingColumn(error, 'project_auto'))
    await supabase.from('site_work_entries').update({ project_id: projectId, updated_at: now }).in('id', ids)
}

/** Wpisy pracownika z okresu (tylko jego własne) z nazwami budów. */
export async function workerHistory(workerId: string, from: string, to: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('site_work_entries')
    .select('kind, hours, project_id, projects(name)')
    .eq('worker_id', workerId)
    .gte('work_date', from)
    .lte('work_date', to)
    .neq('status', 'rejected')
  return (
    (data ?? []) as unknown as { kind: EntryKind; hours: number | null; projects: { name: string } | null }[]
  ).map(r => ({
    kind: r.kind,
    hours: r.hours,
    project_name: r.projects?.name ?? null,
  }))
}

export async function weekHours(workerId: string, from: string, to: string): Promise<number> {
  const rows = await workerHistory(workerId, from, to)
  return rows.filter(r => r.kind === 'hours' && r.project_name).reduce((s, r) => s + (Number(r.hours) || 0), 0)
}

// Panel: pracownicy i przypisania

export interface WorkerRow extends SiteWorker {
  project: { id: string; name: string } | null
  /** Rola na bieżącym projekcie (opis, bez uprawnień) – migracja 449 */
  project_role: string | null
  assigned_since: string | null
  last_entry_at: string | null
  month_hours: number
}

export async function listWorkers(companyId: string, includeInactive = false): Promise<WorkerRow[]> {
  const supabase = createServiceRoleClient()
  let q = supabase.from('site_workers').select(WORKER_COLUMNS).eq('company_id', companyId).order('name')
  if (!includeInactive) q = q.eq('active', true)
  const { data, error } = await q
  if (error) throw new Error(siteDbError(error.message))
  const workers = (data ?? []) as SiteWorker[]
  if (!workers.length) return []
  const ids = workers.map(w => w.id)
  const monthFrom = `${todayWarsaw().slice(0, 7)}-01`
  const [assigns, { data: entries }] = await Promise.all([
    openAssignments(ids),
    rowsIn(ids, part =>
      supabase
        .from('site_work_entries')
        .select('worker_id, kind, hours, project_id, created_at, work_date')
        .in('worker_id', part)
        .gte('work_date', monthFrom)
        .neq('status', 'rejected'),
    ),
  ])
  const { data: last } = await supabase
    .from('site_work_entries')
    .select('worker_id, created_at')
    .in('worker_id', ids)
    .order('created_at', { ascending: false })
    .limit(500)
  return workers.map(w => {
    const a = assigns.find(x => x.worker_id === w.id)
    const mine = (entries ?? []).filter(e => e.worker_id === w.id && e.kind === 'hours' && e.project_id)
    return {
      ...w,
      project: a ? { id: a.project_id, name: a.project_name } : null,
      project_role: a?.role_name ?? null,
      assigned_since: a?.date_from ?? null,
      last_entry_at: ((last ?? []).find(e => e.worker_id === w.id)?.created_at as string | undefined) ?? null,
      month_hours: Math.round(mine.reduce((s, e) => s + (Number(e.hours) || 0), 0) * 100) / 100,
    }
  })
}

export interface OpenAssignment {
  id: string
  worker_id: string
  project_id: string
  project_name: string
  date_from: string
  role_name: string | null
  custom_role_id: string | null
}

/** Bieżące (otwarte) przypisania pracowników z nazwą projektu i rolą; przed migracją 449 bez roli. */
export async function openAssignments(workerIds: string[]): Promise<OpenAssignment[]> {
  if (!workerIds.length) return []
  const supabase = createServiceRoleClient()
  const q = (cols: string) =>
    supabase.from('site_worker_assignments').select(cols).in('worker_id', workerIds).is('date_to', null)
  let res = await q('id, worker_id, project_id, date_from, role_name, custom_role_id, projects(name)')
  if (res.error && missingColumn(res.error, 'role_name'))
    res = await q('id, worker_id, project_id, date_from, projects(name)')
  return (
    (res.data ?? []) as unknown as (Omit<OpenAssignment, 'project_name'> & { projects: { name: string } | null })[]
  ).map(({ projects, ...a }) => ({
    ...a,
    role_name: a.role_name ?? null,
    custom_role_id: a.custom_role_id ?? null,
    project_name: projects?.name ?? '—',
  }))
}

export interface ProjectRole {
  name: string
  custom_role_id: string | null
}

/**
 * Rola na projekcie dla bieżącego przypisania pracownika (opis – bez uprawnień w aplikacji).
 * Zwraca false, gdy pracownik nie ma teraz projektu.
 */
export async function setAssignmentRole(
  companyId: string,
  workerId: string,
  role: ProjectRole | null,
): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('site_worker_assignments')
    .update({ role_name: role?.name ?? null, custom_role_id: role?.custom_role_id ?? null })
    .eq('company_id', companyId)
    .eq('worker_id', workerId)
    .is('date_to', null)
    .select('id')
  if (error) throw new Error(siteDbError(error.message))
  return !!data?.length
}

/** Drugie otwarte przypisanie tego samego pracownika (indeks z migracji 450) – równoległe przeniesienie. */
class OpenAssignmentConflict extends Error {}

/**
 * Przenosi pracowników na budowę (albo zdejmuje z budowy). Pracownik ma najwyżej jedno otwarte
 * przypisanie: dwa równoległe przeniesienia (dwa kliknięcia, dwie osoby) kończą się jednym –
 * przegrany zapis ponawiamy, więc wygrywa ostatnie przeniesienie.
 */
export async function moveWorker(
  companyId: string,
  workerIds: string[],
  projectId: string | null,
  userId: string,
  /** Rola na nowym projekcie; undefined = bez zmiany roli (przy tym samym projekcie) */
  role?: ProjectRole | null,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await moveWorkerOnce(companyId, workerIds, projectId, userId, role)
    } catch (e) {
      if (!(e instanceof OpenAssignmentConflict) || attempt >= 4) {
        throw e instanceof OpenAssignmentConflict
          ? new Error('Pracownik jest właśnie przenoszony – spróbuj ponownie')
          : e
      }
    }
  }
}

/** Przeniesienie na budowę: zamyka bieżące przypisanie (dziś) i otwiera nowe; null = tylko zdejmij z budowy. */
async function moveWorkerOnce(
  companyId: string,
  workerIds: string[],
  projectId: string | null,
  userId: string,
  role?: ProjectRole | null,
) {
  const supabase = createServiceRoleClient()
  const today = todayWarsaw()
  const { data: open } = await supabase
    .from('site_worker_assignments')
    .select('id, worker_id, project_id, date_from')
    .eq('company_id', companyId)
    .in('worker_id', workerIds)
    .is('date_to', null)
  const keep = new Set<string>()
  for (const a of open ?? []) {
    if (projectId && a.project_id === projectId) {
      keep.add(a.worker_id as string)
      if (role !== undefined) await setAssignmentRole(companyId, a.worker_id as string, role)
      continue
    }
    // Przypisanie z dzisiaj zmienione jeszcze dziś: usuwamy, żeby nie zostawiać jednodniowych śladów pomyłki
    if (a.date_from === today) await supabase.from('site_worker_assignments').delete().eq('id', a.id)
    else await supabase.from('site_worker_assignments').update({ date_to: today }).eq('id', a.id)
  }
  if (projectId) {
    const rows = workerIds
      .filter(id => !keep.has(id))
      .map(id => ({
        company_id: companyId,
        worker_id: id,
        project_id: projectId,
        date_from: today,
        created_by: userId,
      }))
    if (rows.length) {
      const roleCols = role ? { role_name: role.name, custom_role_id: role.custom_role_id } : {}
      let { error } = await supabase.from('site_worker_assignments').insert(rows.map(r => ({ ...r, ...roleCols })))
      // Przed migracją 449 (brak kolumn roli) – przypisanie bez roli
      if (error && role && missingColumn(error, 'role_name')) {
        ;({ error } = await supabase.from('site_worker_assignments').insert(rows))
      }
      if (error?.code === '23505') throw new OpenAssignmentConflict(error.message)
      if (error) throw new Error(siteDbError(error.message))
    }
  }
}

export async function assignmentHistory(workerId: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('site_worker_assignments')
    .select('id, project_id, date_from, date_to, projects(name)')
    .eq('worker_id', workerId)
    .order('date_from', { ascending: false })
  return (
    (data ?? []) as unknown as {
      id: string
      project_id: string
      date_from: string
      date_to: string | null
      projects: { name: string } | null
    }[]
  ).map(a => ({
    id: a.id,
    project_id: a.project_id,
    project_name: a.projects?.name ?? '—',
    date_from: a.date_from,
    date_to: a.date_to,
  }))
}

// Dziennik budowy

export interface JournalEntry extends SiteEntry {
  worker_name: string
  worker_kind: WorkerKind
  hourly_rate: number | null
}

/** Wpisy projektu (albo wpisy bez budowy, gdy projectId = null) z danymi pracownika. */
export async function journal(
  companyId: string,
  projectId: string | null,
  opts: { from?: string; to?: string } = {},
): Promise<JournalEntry[]> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('site_work_entries')
    .select(`${ENTRY_COLUMNS}, site_workers(name, kind, hourly_rate)`)
    .eq('company_id', companyId)
    .order('work_date', { ascending: false })
    .order('created_at', { ascending: false })
  q = projectId ? q.eq('project_id', projectId) : q.is('project_id', null)
  if (opts.from) q = q.gte('work_date', opts.from)
  if (opts.to) q = q.lte('work_date', opts.to)
  const { data, error } = await allRows(q)
  if (error) throw new Error(siteDbError(error.message))
  return (
    (data ?? []) as unknown as (SiteEntry & {
      site_workers: { name: string; kind: WorkerKind; hourly_rate: number | null } | null
    })[]
  ).map(({ site_workers, ...e }) => ({
    ...e,
    worker_name: site_workers?.name ?? '—',
    worker_kind: site_workers?.kind ?? 'employee',
    hourly_rate: site_workers?.hourly_rate ?? null,
  }))
}

/**
 * Dziennik w karcie projektu: rachunki przeniesione do kosztów (oficjalny koszt – dokument zakupu)
 * i SZACUNKOWA robocizna z zaakceptowanych godzin (godziny × stawka; nie wchodzi do kosztów projektu,
 * bo oficjalne kwoty ustalają Kadry albo faktura podwykonawcy).
 */
export async function journalCostTotals(
  projectIds: string[],
): Promise<Map<string, { laborEstimate: number; receipts: number; hours: number }>> {
  const out = new Map<string, { laborEstimate: number; receipts: number; hours: number }>()
  if (!projectIds.length) return out
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await rowsIn(projectIds, part =>
      supabase
        .from('site_work_entries')
        .select('project_id, kind, hours, cost_amount, amount, status, site_workers(hourly_rate)')
        .in('project_id', part)
        .in('status', ['approved', 'in_costs']),
    )
    if (error) return out
    for (const r of (data ?? []) as unknown as {
      project_id: string
      kind: string
      hours: number | null
      cost_amount: number | null
      amount: number | null
      status: string
      site_workers: { hourly_rate: number | null } | null
    }[]) {
      const t = out.get(r.project_id) ?? { laborEstimate: 0, receipts: 0, hours: 0 }
      if (r.kind === 'hours') {
        t.hours += Number(r.hours) || 0
        t.laborEstimate += laborCost(r.hours, r.site_workers?.hourly_rate ?? null) ?? 0
      } else if (r.kind === 'receipt' && r.status === 'in_costs') t.receipts += Number(r.cost_amount ?? r.amount) || 0
      out.set(r.project_id, t)
    }
    for (const t of out.values()) {
      t.laborEstimate = Math.round(t.laborEstimate * 100) / 100
      t.receipts = Math.round(t.receipts * 100) / 100
      t.hours = Math.round(t.hours * 100) / 100
    }
  } catch {
    /* brak tabel – bez danych z dziennika */
  }
  return out
}

/** Zaakceptowane godziny w okresie na pracownika (podpowiedź do wypłaty w Kadrach / do faktury podwykonawcy). */
export async function acceptedHours(companyId: string, from: string, to: string) {
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('site_work_entries')
      .select('worker_id, hours, project_id, projects(name), site_workers(name, kind, hourly_rate, employee_id)')
      .eq('company_id', companyId)
      .eq('kind', 'hours')
      .in('status', ['approved', 'in_costs'])
      .gte('work_date', from)
      .lte('work_date', to),
  )
  if (error) throw new Error(siteDbError(error.message))
  const by = new Map<
    string,
    {
      worker_id: string
      name: string
      kind: WorkerKind
      employee_id: string | null
      hourly_rate: number | null
      hours: number
      projects: Map<string, number>
    }
  >()
  for (const r of (data ?? []) as unknown as {
    worker_id: string
    hours: number | null
    projects: { name: string } | null
    site_workers: { name: string; kind: WorkerKind; hourly_rate: number | null; employee_id: string | null } | null
  }[]) {
    const t = by.get(r.worker_id) ?? {
      worker_id: r.worker_id,
      name: r.site_workers?.name ?? '—',
      kind: r.site_workers?.kind ?? 'employee',
      employee_id: r.site_workers?.employee_id ?? null,
      hourly_rate: r.site_workers?.hourly_rate ?? null,
      hours: 0,
      projects: new Map(),
    }
    const h = Number(r.hours) || 0
    t.hours += h
    const pn = r.projects?.name ?? '—'
    t.projects.set(pn, (t.projects.get(pn) ?? 0) + h)
    by.set(r.worker_id, t)
  }
  return [...by.values()]
    .map(t => ({
      worker_id: t.worker_id,
      name: t.name,
      kind: t.kind,
      employee_id: t.employee_id,
      hourly_rate: t.hourly_rate,
      hours: Math.round(t.hours * 100) / 100,
      estimate: laborCost(t.hours, t.hourly_rate),
      projects: [...t.projects.entries()].map(([name, hours]) => ({ name, hours: Math.round(hours * 100) / 100 })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/**
 * „Przenieś do kosztów”: tylko rachunki (godziny są szacunkowe i zostają podpowiedzią);
 * rachunek → dokument zakupu w Moich dokumentach przypięty do budowy (raz; drugi raz tylko zmienia status).
 */
export async function moveToCosts(
  companyId: string,
  entryIds: string[],
  userId: string,
): Promise<{ moved: number; skipped: string[] }> {
  const supabase = createServiceRoleClient()
  const { data, error } = await rowsIn(entryIds, part =>
    supabase
      .from('site_work_entries')
      .select(`${ENTRY_COLUMNS}, site_workers(name, hourly_rate)`)
      .eq('company_id', companyId)
      .in('id', part),
  )
  if (error) throw new Error(siteDbError(error.message))
  const skipped: string[] = []
  let moved = 0
  const now = new Date().toISOString()
  for (const e of (data ?? []) as unknown as (SiteEntry & {
    site_workers: { name: string; hourly_rate: number | null } | null
  })[]) {
    if (!e.project_id) {
      skipped.push(`${e.site_workers?.name ?? 'wpis'}: brak budowy`)
      continue
    }
    if (e.status === 'in_costs' || e.status === 'rejected') continue
    if (e.kind === 'hours') {
      // Godziny są szacunkowe: nie trafiają do kosztów; po akceptacji są podpowiedzią dla Kadr / do faktury podwykonawcy
      skipped.push(
        `${e.site_workers?.name ?? 'godziny'}: godziny są szacunkowe – zaakceptuj je, trafią jako podpowiedź do Kadr`,
      )
      continue
    }
    if (e.kind === 'receipt') {
      // Najpierw warunkowo „zajmujemy” wpis: dwa równoczesne „Do kosztów” nie zrobią dwóch dokumentów (przegląd 15.12, B-07)
      const { data: claimed } = await supabase
        .from('site_work_entries')
        .update({ status: 'in_costs', moved_at: now, moved_by: userId, updated_at: now })
        .eq('id', e.id)
        .eq('company_id', companyId)
        .eq('status', e.status)
        .select('id')
      if (!claimed?.length) continue
      let documentId = e.document_id
      const f = e.files[0]
      if (!documentId && f) {
        const { data: doc, error: docErr } = await insertDocuments(supabase, {
          company_id: companyId,
          file_name: `paragon – ${e.counterparty ?? e.site_workers?.name ?? 'budowa'}`.slice(0, 200),
          original_file_name: f.name,
          document_type: 'receipt',
          description: [e.description, `Z dziennika budowy, wysłał ${e.site_workers?.name ?? 'pracownik'}`]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 5000),
          file_path: f.path,
          file_url: f.url,
          mime_type: f.mime,
          status: 'received',
          source: 'whatsapp',
          uploaded_by: userId,
          month: e.work_date.slice(0, 7),
          amount: e.amount,
          currency: e.amount === null ? null : 'UAH',
          doc_date: e.work_date,
          counterparty: e.counterparty,
          project_id: e.project_id,
          verification_status: 'to_verify',
          verification_note: 'Rachunek od pracownika z budowy – sprawdź kwotę i sprzedawcę.',
          is_test_data: false,
        })
          .select('id')
          .single()
        if (docErr || !doc) {
          await supabase
            .from('site_work_entries')
            .update({ status: e.status, moved_at: null, moved_by: null, updated_at: now })
            .eq('id', e.id)
          skipped.push(`rachunek ${e.counterparty ?? ''}: nie zapisano dokumentu`.trim())
          continue
        }
        documentId = doc.id as string
      }
      await supabase
        .from('site_work_entries')
        .update({
          status: 'in_costs',
          cost_amount: e.amount,
          document_id: documentId,
          moved_at: now,
          moved_by: userId,
          updated_at: now,
        })
        .eq('id', e.id)
      moved++
    } else {
      skipped.push(`${e.site_workers?.name ?? 'wpis'}: do kosztów przenosi się tylko godziny i rachunki`)
    }
  }
  return { moved, skipped }
}

/** Cofnięcie z kosztów: wpis wraca do „Zatwierdzone”; dokument zakupu zostaje (usuwa się go w Moich dokumentach). */
export async function undoCosts(companyId: string, entryIds: string[]) {
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  await supabase
    .from('site_work_entries')
    .update({ status: 'approved', cost_amount: null, moved_at: null, moved_by: null, updated_at: now })
    .eq('company_id', companyId)
    .in('id', entryIds)
    .eq('status', 'in_costs')
}
