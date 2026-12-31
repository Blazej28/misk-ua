import { hasTaxIdLength } from '@/lib/country/ua/ids'
import crypto from 'crypto'
import { requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { COMPANY_CONTRACTS_BUCKET } from '@/lib/contracts/server'
import { storagePathInUse } from '@/lib/security/storage-path'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView, moduleLevelFor } from '@/lib/team'
import { safeFileName } from '@/lib/utils'
import { isDate, isUuid, str } from '@/lib/vehicle-history/core'
import { clientKey, type AgencyProject, type Order } from './core'
import { AGENCY_PROJECT_KINDS, type AgencyDoc } from './projects'
import { agencyOfProject, companyAgencies, ofAgency, permittedAgencies, type Agency } from './scope'
import { isProvider } from './terms'

/**
 * Projekty agencji i ich dokumenty – zapis i odczyt (tylko serwer). Dostęp sprawdza trasa; tu pilnujemy zakresu:
 * projekty i dokumenty z projektu agencji (np. „Tashir”), a nie z całej firmy, która ją prowadzi.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }
type Body = Record<string, unknown>
const now = () => new Date().toISOString()

const PROJECT_COLS = 'id, name, parent_id, kind, status, buyer_name, buyer_nip, site_address, start_date, end_date'
const TERM_COLS = 'payment_days, notice, hours, lodging, transport, clothing, requirements, notes'

/** Czy projekt jest projektem głównym tej agencji albo jednym z projektów w środku. */
export const inAgency = async (companyId: string, projectId: unknown, agency: Agency): Promise<boolean> =>
  !!agency.main && !!(await agencyOfProject(companyId, projectId, [agency]))

/** Czy osoba z Kadr jest pracownikiem jednej z tych agencji (zatrudniony kandydat albo ktoś skierowany do pracy). */
export async function isAgencyWorker(companyId: string, workerId: unknown, agencies: Agency[]): Promise<boolean> {
  if (!isUuid(workerId)) return false
  const [a, b] = await Promise.all([
    db()
      .from('agency_placements')
      .select('order:agency_orders!inner(agency_id)')
      .eq('company_id', companyId)
      .eq('worker_id', workerId),
    db().from('agency_candidates').select('agency_id').eq('company_id', companyId).eq('worker_id', workerId),
  ])
  type A = { agency_id: string | null }
  const at = [
    ...((a.data ?? []) as unknown as { order: A }[]).map(r => r.order.agency_id),
    ...((b.data ?? []) as A[]).map(r => r.agency_id),
  ]
  return at.some(id => agencies.some(x => x.id === id))
}

/** Czy ta osoba widzi całą kartotekę Kadr. Bez tego w agencji pracy widzi i kieruje tylko pracowników agencji. */
export function seesAllWorkers(a: CompanyAccess): boolean {
  if (a.isSuperAdmin) return true
  if (a.agencyOnly) return false
  const level = moduleLevelFor(a.moduleLevels ?? {}, 'hr')
  return level ? level !== 'none' : canView(a.role, a.permissions, 'hr')
}

/**
 * Osoba bez Kadr nie wskaże pracownika spoza agencji (skierowanie otwiera jego teczkę – audyt P2-01), osoba tylko od
 * agencji – także projektu spoza niej, a właściciel – projektu innej swojej agencji. Zwraca komunikat albo null.
 */
export async function outsideAgency(
  access: CompanyAccess,
  companyId: string,
  b: Body,
  agency: Agency,
  agencies: Agency[],
): Promise<string | null> {
  if (b.worker_id && !seesAllWorkers(access) && !(await isAgencyWorker(companyId, b.worker_id, agencies)))
    return 'Wybierz pracownika agencji. Osobę spoza agencji może skierować ktoś z dostępem do Kadr.'
  if (!b.project_id) return null
  const at = await agencyOfProject(companyId, b.project_id)
  return at
    ? at.id === agency.id
      ? null
      : 'Wybierz projekt tej agencji.'
    : access.agencyOnly
      ? 'Wybierz projekt agencji.'
      : null
}

/**
 * Teczka pracownika agencji dla osoby, której właściciel dał moduł „Agencja pracy”, ale nie dał Kadr:
 * tylko pracownicy agencji, reszta kartoteki zostaje zamknięta.
 */
export async function agencyWorkerAccess(companyId: string, workerId: string, write: boolean) {
  const g = await requireCompanyAccess(companyId, {
    module: 'work_agency',
    permission: write ? 'hr' : undefined,
    view: write ? undefined : 'hr',
    write,
  })
  if (g.error || !g.access.moduleLevels?.work_agency) return null
  return (await isAgencyWorker(companyId, workerId, await permittedAgencies(companyId, g.access))) ? g.access : null
}

/** Projekty do modułu: bez projektów innych agencji, a osoba tylko od agencji dostaje sam jej projekt i jego części. */
export async function loadProjects(
  companyId: string,
  { main }: Agency,
  others: (string | null)[],
  agencyOnly: boolean,
): Promise<R<{ projects: AgencyProject[] }>> {
  if (agencyOnly && !main) return { projects: [] }
  let q = db().from('projects').select(PROJECT_COLS).eq('company_id', companyId)
  if (agencyOnly) q = q.or(`id.eq.${main},parent_id.eq.${main}`)
  const [projects, terms] = await Promise.all([
    allRows(q.order('name')),
    allRows(
      db()
        .from('agency_project_terms')
        .select(`project_id, ${TERM_COLS}`)
        .eq('company_id', companyId)
        .order('project_id'),
      { key: 'project_id' },
    ),
  ])
  const e = projects.error ?? terms.error
  if (e) return { error: e.message }
  const byId = new Map(
    ((terms.data ?? []) as unknown as (NonNullable<AgencyProject['terms']> & { project_id: string })[]).map(
      ({ project_id, ...t }) => [project_id, t] as const,
    ),
  )
  return {
    projects: ((projects.data ?? []) as unknown as Omit<AgencyProject, 'terms'>[])
      .filter(p => !others.includes(p.id) && !(p.parent_id && others.includes(p.parent_id)))
      .map(p => ({ ...p, terms: byId.get(p.id) ?? null })),
  }
}

const date = (v: unknown): string | null | undefined => (v == null || v === '' ? null : isDate(v) ? v : undefined)

function projectBody(b: Body, create: boolean): { error: string } | { fields: Body; terms: Body } {
  const f: Body = {}
  const t: Body = {}
  if ('name' in b || create) {
    f.name = str(b.name, 200)
    if (!f.name) return { error: 'Wpisz nazwę projektu.' }
  }
  if ('kind' in b) {
    if (b.kind !== 'lodging' && !Object.hasOwn(AGENCY_PROJECT_KINDS, String(b.kind)))
      return { error: 'Wybierz rodzaj projektu.' }
    f.kind = b.kind
  } else if (create) f.kind = 'workplace'
  if ('buyer_name' in b) f.buyer_name = str(b.buyer_name, 200)
  if ('buyer_nip' in b) {
    const nip = String(b.buyer_nip ?? '').replace(/[\s-]/g, '')
    if (nip && !hasTaxIdLength(nip)) return { error: 'Код ЄДРПОУ має 8 цифр, РНОКПП – 10, ІПН – 12.' }
    f.buyer_nip = nip || null
  }
  if ('site_address' in b) f.site_address = str(b.site_address, 300)
  for (const k of ['start_date', 'end_date'] as const)
    if (k in b) {
      const d = date(b[k])
      if (d === undefined) return { error: 'Sprawdź daty.' }
      f[k] = d
    }
  if (f.start_date && f.end_date && String(f.end_date) < String(f.start_date))
    return { error: 'Koniec projektu nie może być przed początkiem.' }
  if ('status' in b) {
    if (b.status !== 'active' && b.status !== 'finished') return { error: 'Wybierz status.' }
    f.status = b.status
  }
  if ('payment_days' in b) {
    const empty = b.payment_days == null || b.payment_days === ''
    const n = Number(b.payment_days)
    if (!empty && (!Number.isInteger(n) || n < 0 || n > 365)) return { error: 'Termin płatności to od 0 do 365 dni.' }
    t.payment_days = empty ? null : n
  }
  for (const k of ['notice', 'hours', 'requirements', 'notes'] as const) if (k in b) t[k] = str(b[k], 2000)
  for (const k of ['lodging', 'transport', 'clothing'] as const) if (k in b) t[k] = isProvider(b[k]) ? b[k] : null
  return { fields: f, terms: t }
}

/** Nowy projekt agencji albo zmiana jego danych i warunków. `main: true` – projekt główny agencji (tylko firma). */
export async function saveProject(
  companyId: string,
  b: Body,
  access: CompanyAccess,
  agency: Agency,
  id?: string,
): Promise<R<{ id: string }>> {
  const r = projectBody(b, !id)
  if ('error' in r) return r
  const main = agency.main
  const userId = access.user.id
  let projectId = id
  if (id) {
    if (id === main || !(await inAgency(companyId, id, agency))) return { error: 'Nie znaleziono projektu agencji.' }
    if (Object.keys(r.fields).length) {
      const { error } = await db()
        .from('projects')
        .update({ ...r.fields, updated_at: now() })
        .eq('company_id', companyId)
        .eq('id', id)
      if (error) return { error: error.message }
    }
  } else {
    const first = b.main === true
    if (first && access.agencyOnly) return { error: 'Projekt agencji wybiera właściciel firmy.' }
    if (first && agency.id) return { error: 'Ta agencja ma już swój projekt.' }
    if (!first && !main) return { error: 'Najpierw wybierz projekt agencji w zakładce „Projekty”.' }
    const { data, error } = await db()
      .from('projects')
      .insert({
        ...r.fields,
        ...(first ? { kind: 'project' } : { parent_id: main }),
        company_id: companyId,
        created_by: userId,
      })
      .select('id')
      .single()
    if (error) return { error: error.message }
    projectId = (data as { id: string }).id
    if (first) {
      const { error: e } = await db()
        .from('agency_settings')
        .upsert(
          { company_id: companyId, project_id: projectId, updated_by: userId, updated_at: now() },
          { onConflict: 'company_id' },
        )
      if (e) return { error: e.message }
    }
  }
  if (Object.keys(r.terms).length) {
    const { error } = await db()
      .from('agency_project_terms')
      .upsert(
        { ...r.terms, project_id: projectId, company_id: companyId, updated_by: userId, updated_at: now() },
        { onConflict: 'project_id' },
      )
    if (error) return { error: error.message }
  }
  return { id: projectId! }
}

/* ---------- dokumenty ---------- */

const DOC_COLS =
  'id, project_id, category, title, counterparty_name, counterparty_nip, contract_number, valid_to, storage_path'

/** Dokumenty agencji: przypięte do jej projektów, a poza osobą tylko od agencji także starsze, bez projektu. */
export async function loadDocs(
  companyId: string,
  projectIds: string[],
  orders: Pick<Order, 'client_name' | 'client_nip'>[],
  /** Starsze dokumenty firmy bez projektu: tylko w pierwszej agencji i nie dla osoby tylko od agencji */
  loose_too: boolean,
): Promise<R<{ documents: (AgencyDoc & { path: string | null })[] }>> {
  const [mine, loose, terms] = await Promise.all([
    rowsIn(projectIds, part =>
      db().from('company_contracts').select(DOC_COLS).eq('company_id', companyId).in('project_id', part),
    ),
    !loose_too
      ? { data: [], error: null }
      : allRows(
          db()
            .from('company_contracts')
            .select(DOC_COLS)
            .eq('company_id', companyId)
            .is('project_id', null)
            .in('category', ['own', 'client'])
            .order('id'),
        ),
    rowsIn(projectIds, part =>
      db()
        .from('project_contracts')
        .select('id, project_id, counterparty_name, contract_number, subject, storage_path')
        .eq('company_id', companyId)
        .in('project_id', part),
    ),
  ])
  const e = mine.error ?? loose.error ?? terms.error
  if (e) return { error: e.message }
  type Row = Omit<AgencyDoc, 'has_file' | 'readonly'> & { counterparty_nip: string | null; storage_path: string | null }
  const clients = new Set(orders.map(clientKey))
  const old = ((loose.data ?? []) as unknown as Row[]).filter(r =>
    r.category === 'own'
      ? /kraz|agencj/i.test(r.title)
      : !!r.counterparty_name &&
        clients.has(clientKey({ client_name: r.counterparty_name, client_nip: r.counterparty_nip })),
  )
  const doc = ({ storage_path, counterparty_nip: _nip, ...r }: Row, readonly = false) => ({
    ...r,
    has_file: !!storage_path,
    readonly,
    path: storage_path,
  })
  return {
    documents: [
      ...((mine.data ?? []) as unknown as Row[]).map(r => doc(r)),
      ...old.map(r => doc(r)),
      ...((terms.data ?? []) as unknown as (Row & { subject: string | null })[]).map(({ subject, ...r }) =>
        doc(
          {
            ...r,
            category: 'client',
            title: subject || (r.contract_number ? `Umowa ${r.contract_number}` : 'Umowa z firmą'),
            valid_to: null,
            counterparty_nip: null,
          },
          true,
        ),
      ),
    ].sort((a, b) => a.title.localeCompare(b.title, 'pl')),
  }
}

/** Jeden dokument z listy, którą ta osoba widzi w module, i agencja, do której należy. */
async function findDoc(companyId: string, id: string, access: CompanyAccess) {
  for (const agency of await permittedAgencies(companyId, access)) {
    const doc = await findDocIn(companyId, id, agency, !!access.agencyOnly)
    if (doc) return { ...doc, agency }
  }
  return null
}

async function findDocIn(companyId: string, id: string, agency: Agency, agencyOnly: boolean) {
  const { main } = agency
  const [tree, orders] = await Promise.all([
    main
      ? allRows(
          db()
            .from('projects')
            .select('id')
            .eq('company_id', companyId)
            .or(`id.eq.${main},parent_id.eq.${main}`)
            .order('id'),
        )
      : { data: [], error: null },
    allRows(
      ofAgency(
        db().from('agency_orders').select('id, client_name, client_nip').eq('company_id', companyId),
        agency,
      ).order('id'),
    ),
  ])
  const e = tree.error ?? orders.error
  if (e) throw new Error(e.message)
  const r = await loadDocs(
    companyId,
    ((tree.data ?? []) as { id: string }[]).map(p => p.id),
    (orders.data ?? []) as unknown as Pick<Order, 'client_name' | 'client_nip'>[],
    !agencyOnly && !agency.id,
  )
  if ('error' in r) throw new Error(r.error)
  return r.documents.find(x => x.id === id) ?? null
}

export async function docUrl(companyId: string, id: string, access: CompanyAccess): Promise<R<{ url: string }>> {
  const d = await findDoc(companyId, id, access)
  if (!d?.path) return { error: 'Nie znaleziono pliku.' }
  const { data, error } = await db().storage.from(COMPANY_CONTRACTS_BUCKET).createSignedUrl(d.path, 300)
  return error || !data ? { error: 'Nie udało się pobrać pliku.' } : { url: data.signedUrl }
}

const MAX_BYTES = 20 * 1024 * 1024

export async function saveDoc(
  companyId: string,
  b: Body,
  access: CompanyAccess,
  /** Agencja nowego dokumentu; zapisany zostaje w swojej */
  picked: Agency | null,
  id?: string,
): Promise<R<{ id: string } | { path: string; token: string }>> {
  const prefix = `umowy/${companyId}/`
  if (b.action === 'prepare') {
    if (Number(b.size ?? 0) > MAX_BYTES) return { error: 'Plik może mieć najwyżej 20 MB.' }
    const name = safeFileName(String(b.file_name ?? 'umowa.pdf'), 'umowa.pdf')
    const { data, error } = await db()
      .storage.from(COMPANY_CONTRACTS_BUCKET)
      .createSignedUploadUrl(`${prefix}${crypto.randomUUID().slice(0, 8)}/${name}`)
    return error || !data ? { error: 'Nie udało się przygotować wysyłki.' } : { path: data.path, token: data.token }
  }
  const old = id ? await findDoc(companyId, id, access) : null
  if (id && (!old || old.readonly)) return { error: 'Nie znaleziono dokumentu.' }
  const agency = old?.agency ?? picked
  if (!agency) return { error: 'Nie znaleziono dokumentu.' }
  const f: Body = {}
  if ('project_id' in b || !id) {
    const project = b.project_id || agency.main
    // Bez projektu agencji dokument zostaje przy firmie, tak jak przed podziałem na projekty
    if (project && !(await inAgency(companyId, project, agency))) return { error: 'Wybierz projekt agencji.' }
    if (!project && access.agencyOnly) return { error: 'Projekt agencji wybiera właściciel firmy.' }
    f.project_id = project
    if (project) {
      const { data } = await db()
        .from('projects')
        .select('buyer_name, buyer_nip')
        .eq('id', String(project))
        .maybeSingle()
      const p = data as { buyer_name: string | null; buyer_nip: string | null } | null
      if (p?.buyer_name) Object.assign(f, { counterparty_name: p.buyer_name, counterparty_nip: p.buyer_nip })
    }
  }
  if ('category' in b || !id) f.category = b.category === 'client' ? 'client' : 'own'
  if ('title' in b || !id) {
    f.title = str(b.title, 200)
    if (!f.title) return { error: 'Wpisz nazwę dokumentu.' }
  }
  if ('contract_number' in b) f.contract_number = str(b.contract_number, 100)
  if ('valid_to' in b) {
    const d = date(b.valid_to)
    if (d === undefined) return { error: 'Sprawdź datę ważności.' }
    f.valid_to = d
  }
  if (!id && typeof b.path === 'string') {
    if (!b.path.startsWith(prefix) || b.path.includes('..')) return { error: 'Nieprawidłowy plik.' }
    if (await storagePathInUse('company_contracts', 'storage_path', b.path))
      return { error: 'Ten plik jest już przypięty do innej umowy.' }
    Object.assign(f, {
      storage_path: b.path,
      file_name: String(b.file_name ?? 'umowa').slice(0, 200),
      mime_type: typeof b.mime_type === 'string' ? b.mime_type.slice(0, 100) : null,
      size_bytes: Number(b.size ?? 0) || null,
    })
  }
  const q = id
    ? db()
        .from('company_contracts')
        .update({ ...f, updated_at: now() })
        .eq('company_id', companyId)
        .eq('id', id)
    : db()
        .from('company_contracts')
        .insert({ ...f, company_id: companyId, created_by: access.user.id })
  const { data, error } = await q.select('id').single()
  return error ? { error: error.message } : (data as { id: string })
}

export async function deleteDoc(companyId: string, id: string, access: CompanyAccess): Promise<R<{ ok: true }>> {
  const d = await findDoc(companyId, id, access)
  if (!d || d.readonly) return { error: 'Nie znaleziono dokumentu.' }
  const { error } = await db().from('company_contracts').delete().eq('company_id', companyId).eq('id', id)
  if (error) return { error: error.message }
  if (d.path && !(await storagePathInUse('company_contracts', 'storage_path', d.path, id)))
    await db()
      .storage.from(COMPANY_CONTRACTS_BUCKET)
      .remove([d.path])
      .catch(() => null)
  return { ok: true }
}

/* ---------- nazwa i logo ---------- */

/** Logo agencji (z zakładki „Strona internetowa”) jako adres data:. */
export async function agencyLogo(companyId: string, agency: Agency): Promise<string | null> {
  const { data } = await ofAgency(
    db().from('agency_sites').select('logo_data').eq('company_id', companyId),
    agency,
  ).maybeSingle()
  return (data as { logo_data: string | null } | null)?.logo_data || null
}

/** Logo na fakturze wystawionej na projekt agencji; sprzedawcą zostaje firma, która ją prowadzi. */
export async function agencyLogoForProject(companyId: string, projectId: unknown): Promise<string | null> {
  try {
    const agency = await agencyOfProject(companyId, projectId)
    return agency ? await agencyLogo(companyId, agency) : null
  } catch {
    return null
  }
}

/* ---------- kolejne agencje ---------- */

/** Kolejna agencja firmy: z nowym projektem (nazwa) albo z projektem, który już jest w „Projektach”. */
export async function addAgency(companyId: string, b: Body, userId: string): Promise<R<{ id: string }>> {
  const all = await companyAgencies(companyId)
  if (!all[0].main) return { error: 'Najpierw wybierz projekt pierwszej agencji w zakładce „Projekty”.' }
  let id = b.project_id
  if (id) {
    if (!isUuid(id)) return { error: 'Nie znaleziono projektu.' }
    const { data, error } = await db()
      .from('projects')
      .select('id, parent_id')
      .eq('company_id', companyId)
      .eq('id', id)
      .maybeSingle()
    if (error) return { error: error.message }
    if (!data) return { error: 'Nie znaleziono projektu.' }
    if (data.parent_id) return { error: 'Ten projekt jest częścią innego. Wybierz projekt główny.' }
    if (all.some(a => a.main === id)) return { error: 'Ten projekt ma już swoją agencję.' }
  } else {
    const name = str(b.name, 200)
    if (!name) return { error: 'Wpisz nazwę agencji.' }
    const { data, error } = await db()
      .from('projects')
      .insert({ name, kind: 'project', company_id: companyId, created_by: userId })
      .select('id')
      .single()
    if (error) return { error: error.message }
    id = (data as { id: string }).id
  }
  const { error } = await db().from('agencies').insert({ project_id: id, company_id: companyId, created_by: userId })
  if (error) return { error: error.code === '23505' ? 'Ten projekt ma już swoją agencję.' : error.message }
  return { id: String(id) }
}

/** Usuwa pustą agencję; jej projekt zostaje w „Projektach”. */
export async function removeAgency(companyId: string, id: string): Promise<R<{ ok: true }>> {
  if (!isUuid(id)) return { error: 'Nie znaleziono agencji.' }
  const used = await Promise.all([
    ...['agency_candidates', 'agency_orders', 'agency_jobs', 'agency_sites'].map(t =>
      db().from(t).select('id').eq('company_id', companyId).eq('agency_id', id).limit(1),
    ),
    db().from('projects').select('id').eq('company_id', companyId).eq('parent_id', id).limit(1),
  ])
  const e = used.find(r => r.error)?.error
  if (e) return { error: e.message }
  if (used.some(r => r.data?.length))
    return { error: 'Ta agencja ma już projekty, kandydatów, zamówienia albo stronę, więc nie można jej usunąć.' }
  const { data, error } = await db()
    .from('agencies')
    .delete()
    .eq('company_id', companyId)
    .eq('project_id', id)
    .select('project_id')
  if (error) return { error: error.message }
  return data?.length ? { ok: true } : { error: 'Nie znaleziono agencji.' }
}
