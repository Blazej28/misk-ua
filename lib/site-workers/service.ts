import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleFlags } from '@/lib/modules'
import { phoneVariants, normalizePhone } from '@/lib/phone'
import { laborCost, todayWarsaw, type EntryKind, type ProjectRef, type WorkerKind } from './core'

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
}

export const WORKER_COLUMNS = 'id, company_id, name, phone, kind, hourly_rate, employee_id, note, active, welcomed_at, created_at'
export const ENTRY_COLUMNS =
  'id, company_id, worker_id, project_id, work_date, kind, hours, description, files, amount, counterparty, status, cost_amount, document_id, moved_at, raw_text, created_at'

/** Komunikat dla brakujących tabel (przed uruchomieniem migracji 099). */
export function siteDbError(message: string): string {
  return /relation .* does not exist|Could not find the table|schema cache/i.test(message)
    ? 'Brak tabel modułu „Pracownicy na budowach”. Uruchom w Supabase skrypt scripts/099-pracownicy-na-budowach.sql.'
    : message
}

// ==================== WhatsApp: kim jest numer ====================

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
  const { data: workers, error } = await supabase.from('site_workers').select(WORKER_COLUMNS).in('phone', phoneVariants(e164)).eq('active', true)
  if (error || !workers?.length) return []
  const companyIds = [...new Set(workers.map(w => w.company_id as string))]
  const { data: companies } = await supabase.from('companies').select('id, name, nip, disabled_modules, deleted_at').in('id', companyIds)
  const okCompanies = (companies ?? []).filter(c => !c.deleted_at && moduleFlags(c.disabled_modules as string[] | null).site_workers)
  if (!okCompanies.length) return []
  const okIds = okCompanies.map(c => c.id as string)
  const ws = (workers as SiteWorker[]).filter(w => okIds.includes(w.company_id))
  const [{ data: projects }, { data: assigns }] = await Promise.all([
    supabase.from('projects').select('id, name, company_id').in('company_id', okIds).eq('status', 'active'),
    supabase.from('site_worker_assignments').select('worker_id, project_id').in('worker_id', ws.map(w => w.id)).is('date_to', null),
  ])
  return ws.map(w => {
    const c = okCompanies.find(x => x.id === w.company_id)!
    return {
      worker: w,
      company: { id: c.id as string, name: c.name as string, nip: (c.nip as string | null) ?? null },
      projects: (projects ?? []).filter(p => p.company_id === w.company_id).map(p => ({ id: p.id as string, name: p.name as string })),
      assignedIds: (assigns ?? []).filter(a => a.worker_id === w.id).map(a => a.project_id as string),
    }
  })
}

/** Firma, do której ostatnio pisał ten pracownik (gdy numer jest w kilku firmach). */
export async function lastWorkerCompany(workerIds: string[]): Promise<string | null> {
  if (!workerIds.length) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('site_work_entries').select('company_id').in('worker_id', workerIds).order('created_at', { ascending: false }).limit(1)
  return (data?.[0]?.company_id as string | undefined) ?? null
}

export async function insertEntry(row: Partial<SiteEntry> & { company_id: string; worker_id: string; kind: EntryKind; whatsapp_message_id?: string | null }) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('site_work_entries').insert(row).select(ENTRY_COLUMNS).single()
  if (error) throw new Error(siteDbError(error.message))
  return data as SiteEntry
}

/** Wpisy pracownika bez budowy z ostatnich 2 godzin (do odpowiedzi samą nazwą budowy). */
export async function recentUnassigned(workerId: string): Promise<SiteEntry[]> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 2 * 3600_000).toISOString()
  const { data } = await supabase
    .from('site_work_entries')
    .select(ENTRY_COLUMNS)
    .eq('worker_id', workerId)
    .is('project_id', null)
    .eq('status', 'new')
    .gte('created_at', since)
  return (data ?? []) as SiteEntry[]
}

export async function assignEntries(ids: string[], projectId: string) {
  if (!ids.length) return
  const supabase = createServiceRoleClient()
  await supabase.from('site_work_entries').update({ project_id: projectId, updated_at: new Date().toISOString() }).in('id', ids)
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
  return ((data ?? []) as unknown as { kind: EntryKind; hours: number | null; projects: { name: string } | null }[]).map(r => ({
    kind: r.kind,
    hours: r.hours,
    project_name: r.projects?.name ?? null,
  }))
}

export async function weekHours(workerId: string, from: string, to: string): Promise<number> {
  const rows = await workerHistory(workerId, from, to)
  return rows.filter(r => r.kind === 'hours' && r.project_name).reduce((s, r) => s + (Number(r.hours) || 0), 0)
}

// ==================== Panel: pracownicy i przypisania ====================

export interface WorkerRow extends SiteWorker {
  project: { id: string; name: string } | null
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
  const [{ data: assigns }, { data: entries }] = await Promise.all([
    supabase.from('site_worker_assignments').select('worker_id, project_id, date_from, projects(name)').in('worker_id', ids).is('date_to', null),
    supabase.from('site_work_entries').select('worker_id, kind, hours, project_id, created_at, work_date').in('worker_id', ids).gte('work_date', monthFrom).neq('status', 'rejected'),
  ])
  const { data: last } = await supabase.from('site_work_entries').select('worker_id, created_at').in('worker_id', ids).order('created_at', { ascending: false }).limit(500)
  return workers.map(w => {
    const a = (assigns ?? []).find(x => x.worker_id === w.id) as { project_id: string; date_from: string; projects: { name: string } | null } | undefined
    const mine = (entries ?? []).filter(e => e.worker_id === w.id && e.kind === 'hours' && e.project_id)
    return {
      ...w,
      project: a ? { id: a.project_id, name: a.projects?.name ?? '—' } : null,
      assigned_since: a?.date_from ?? null,
      last_entry_at: ((last ?? []).find(e => e.worker_id === w.id)?.created_at as string | undefined) ?? null,
      month_hours: Math.round(mine.reduce((s, e) => s + (Number(e.hours) || 0), 0) * 100) / 100,
    }
  })
}

/** Przeniesienie na budowę: zamyka bieżące przypisanie (dziś) i otwiera nowe; null = tylko zdejmij z budowy. */
export async function moveWorker(companyId: string, workerIds: string[], projectId: string | null, userId: string) {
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
      continue
    }
    // Przypisanie z dzisiaj zmienione jeszcze dziś: usuwamy, żeby nie zostawiać jednodniowych śladów pomyłki
    if (a.date_from === today) await supabase.from('site_worker_assignments').delete().eq('id', a.id)
    else await supabase.from('site_worker_assignments').update({ date_to: today }).eq('id', a.id)
  }
  if (projectId) {
    const rows = workerIds.filter(id => !keep.has(id)).map(id => ({ company_id: companyId, worker_id: id, project_id: projectId, date_from: today, created_by: userId }))
    if (rows.length) {
      const { error } = await supabase.from('site_worker_assignments').insert(rows)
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
  return ((data ?? []) as unknown as { id: string; project_id: string; date_from: string; date_to: string | null; projects: { name: string } | null }[]).map(a => ({
    id: a.id,
    project_id: a.project_id,
    project_name: a.projects?.name ?? '—',
    date_from: a.date_from,
    date_to: a.date_to,
  }))
}

// ==================== Dziennik budowy ====================

export interface JournalEntry extends SiteEntry {
  worker_name: string
  worker_kind: WorkerKind
  hourly_rate: number | null
}

/** Wpisy projektu (albo wpisy bez budowy, gdy projectId = null) z danymi pracownika. */
export async function journal(companyId: string, projectId: string | null, opts: { from?: string; to?: string } = {}): Promise<JournalEntry[]> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('site_work_entries')
    .select(`${ENTRY_COLUMNS}, site_workers(name, kind, hourly_rate)`)
    .eq('company_id', companyId)
    .order('work_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000)
  q = projectId ? q.eq('project_id', projectId) : q.is('project_id', null)
  if (opts.from) q = q.gte('work_date', opts.from)
  if (opts.to) q = q.lte('work_date', opts.to)
  const { data, error } = await q
  if (error) throw new Error(siteDbError(error.message))
  return ((data ?? []) as unknown as (SiteEntry & { site_workers: { name: string; kind: WorkerKind; hourly_rate: number | null } | null })[]).map(({ site_workers, ...e }) => ({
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
export async function journalCostTotals(projectIds: string[]): Promise<Map<string, { laborEstimate: number; receipts: number; hours: number }>> {
  const out = new Map<string, { laborEstimate: number; receipts: number; hours: number }>()
  if (!projectIds.length) return out
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('site_work_entries')
      .select('project_id, kind, hours, cost_amount, amount, status, site_workers(hourly_rate)')
      .in('project_id', projectIds)
      .in('status', ['approved', 'in_costs'])
    if (error) return out
    for (const r of (data ?? []) as unknown as { project_id: string; kind: string; hours: number | null; cost_amount: number | null; amount: number | null; status: string; site_workers: { hourly_rate: number | null } | null }[]) {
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
  const { data, error } = await supabase
    .from('site_work_entries')
    .select('worker_id, hours, project_id, projects(name), site_workers(name, kind, hourly_rate, employee_id)')
    .eq('company_id', companyId)
    .eq('kind', 'hours')
    .in('status', ['approved', 'in_costs'])
    .gte('work_date', from)
    .lte('work_date', to)
  if (error) throw new Error(siteDbError(error.message))
  const by = new Map<string, { worker_id: string; name: string; kind: WorkerKind; employee_id: string | null; hourly_rate: number | null; hours: number; projects: Map<string, number> }>()
  for (const r of (data ?? []) as unknown as { worker_id: string; hours: number | null; projects: { name: string } | null; site_workers: { name: string; kind: WorkerKind; hourly_rate: number | null; employee_id: string | null } | null }[]) {
    const t = by.get(r.worker_id) ?? { worker_id: r.worker_id, name: r.site_workers?.name ?? '—', kind: r.site_workers?.kind ?? 'employee', employee_id: r.site_workers?.employee_id ?? null, hourly_rate: r.site_workers?.hourly_rate ?? null, hours: 0, projects: new Map() }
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
export async function moveToCosts(companyId: string, entryIds: string[], userId: string): Promise<{ moved: number; skipped: string[] }> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('site_work_entries')
    .select(`${ENTRY_COLUMNS}, site_workers(name, hourly_rate)`)
    .eq('company_id', companyId)
    .in('id', entryIds)
  if (error) throw new Error(siteDbError(error.message))
  const skipped: string[] = []
  let moved = 0
  const now = new Date().toISOString()
  for (const e of (data ?? []) as unknown as (SiteEntry & { site_workers: { name: string; hourly_rate: number | null } | null })[]) {
    if (!e.project_id) {
      skipped.push(`${e.site_workers?.name ?? 'wpis'}: brak budowy`)
      continue
    }
    if (e.status === 'in_costs' || e.status === 'rejected') continue
    if (e.kind === 'hours') {
      // Godziny są szacunkowe: nie trafiają do kosztów; po akceptacji są podpowiedzią dla Kadr / do faktury podwykonawcy
      skipped.push(`${e.site_workers?.name ?? 'godziny'}: godziny są szacunkowe – zaakceptuj je, trafią jako podpowiedź do Kadr`)
      continue
    }
    if (e.kind === 'receipt') {
      let documentId = e.document_id
      const f = e.files[0]
      if (!documentId && f) {
        const { data: doc, error: docErr } = await supabase
          .from('documents')
          .insert({
            company_id: companyId,
            file_name: `paragon – ${e.counterparty ?? e.site_workers?.name ?? 'budowa'}`.slice(0, 200),
            original_file_name: f.name,
            document_type: 'receipt',
            description: [e.description, `Z dziennika budowy, wysłał ${e.site_workers?.name ?? 'pracownik'}`].filter(Boolean).join(' · ').slice(0, 5000),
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
          skipped.push(`rachunek ${e.counterparty ?? ''}: ${docErr?.message ?? 'nie zapisano dokumentu'}`.trim())
          continue
        }
        documentId = doc.id as string
      }
      await supabase
        .from('site_work_entries')
        .update({ status: 'in_costs', cost_amount: e.amount, document_id: documentId, moved_at: now, moved_by: userId, updated_at: now })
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
