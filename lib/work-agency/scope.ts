import { NextResponse } from 'next/server'
import type { CompanyAccess } from '@/lib/auth/company-access'
import { guardModule, guardModuleRow } from '@/lib/modules/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { FIRST_AGENCY, type AgencyRole } from '@/lib/team'
import { isUuid } from '@/lib/vehicle-history/core'

/**
 * Kilka agencji w jednej firmie (tylko serwer). Każda ma swój projekt główny, nazwę, stronę i ludzi; wpis do KRAZ jest
 * wspólny. Pierwsza agencja ma w bazie puste agency_id, kolejne – numer swojego projektu głównego (tabela agencies).
 */
export interface Agency {
  /** agency_id w bazie; null = pierwsza agencja firmy */
  id: string | null
  /** Projekt główny; pierwsza agencja może go jeszcze nie mieć */
  main: string | null
}

const db = () => createServiceRoleClient()
export const agencyKey = (a: Pick<Agency, 'id'>) => a.id ?? FIRST_AGENCY

/** Zapytanie zawężone do jednej agencji. */
export function ofAgency<Q>(q: Q, a: Pick<Agency, 'id'>): Q {
  // Bez wnioskowania typów zapytania: przy długich listach kolumn kompilator nie kończy liczyć
  const f = q as unknown as { is: (c: string, v: null) => Q; eq: (c: string, v: string) => Q }
  return a.id ? f.eq('agency_id', a.id) : f.is('agency_id', null)
}

/** Wszystkie agencje firmy, najstarsza pierwsza. */
export async function companyAgencies(companyId: string): Promise<Agency[]> {
  const [first, more] = await Promise.all([
    db().from('agency_settings').select('project_id').eq('company_id', companyId).maybeSingle(),
    db().from('agencies').select('project_id').eq('company_id', companyId).order('created_at').limit(100),
  ])
  const e = first.error ?? more.error
  if (e) throw new Error(e.message)
  return [
    { id: null, main: (first.data as { project_id: string | null } | null)?.project_id ?? null },
    ...((more.data ?? []) as { project_id: string }[]).map(r => ({ id: r.project_id, main: r.project_id })),
  ]
}

/** Agencja, w której drzewie projektów jest ten projekt (projekt główny albo projekt w środku). */
export async function agencyOfProject(
  companyId: string,
  projectId: unknown,
  agencies?: Agency[],
): Promise<Agency | null> {
  if (!isUuid(projectId)) return null
  const all = agencies ?? (await companyAgencies(companyId))
  const { data, error } = await db()
    .from('projects')
    .select('id, parent_id')
    .eq('company_id', companyId)
    .eq('id', projectId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const p = data as { id: string; parent_id: string | null } | null
  return (p && all.find(a => a.main && (a.main === p.id || a.main === p.parent_id))) || null
}

/**
 * Agencje, które ta osoba może otworzyć. Właściciel i osoby z Kadr widzą wszystkie, brygadzista te, w których ma
 * projekt, a pozostali z zespołu tylko wskazane (bez wskazania: pierwszą).
 */
export async function permittedAgencies(companyId: string, access: CompanyAccess): Promise<Agency[]> {
  const all = await companyAgencies(companyId)
  if (access.agency?.role === 'foreman') {
    const mine = await Promise.all(access.agency.projects.map(p => agencyOfProject(companyId, p, all)))
    const found = all.filter(a => mine.some(m => m?.main === a.main && m?.id === a.id))
    return found.length ? found : all.slice(0, 1)
  }
  return access.agencies ? all.filter(a => access.agencies!.includes(agencyKey(a))) : all
}

const notFound = () => NextResponse.json({ error: 'Nie znaleziono.' }, { status: 404 })
type Guarded = { companyId: string; userId: string; access: CompanyAccess; agency: Agency; agencies: Agency[] }
type G<X> = Promise<(X & { error?: undefined }) | { error: NextResponse }>

/** Dostęp do modułu i wybranej agencji; bez wskazania pierwsza, którą ta osoba może otworzyć. */
export async function guardAgency(
  companyId: string | null,
  wanted: unknown,
  write = false,
  roles?: AgencyRole[],
): G<Guarded> {
  const g = await guardModule('work_agency', companyId, write, 'hr', roles)
  if (g.error) return { error: g.error }
  const agencies = await permittedAgencies(companyId!, g.access)
  const agency = wanted ? agencies.find(a => agencyKey(a) === wanted) : agencies[0]
  // Przy odczycie zapamiętana, a już niedostępna agencja nie blokuje ekranu; zapis musi trafić we właściwą
  const picked = agency ?? (write ? undefined : agencies[0])
  if (!picked)
    return {
      error: NextResponse.json({ error: 'Nie masz dostępu do tej agencji. Odśwież stronę.' }, { status: 403 }),
    }
  return { companyId: companyId!, userId: g.userId, access: g.access, agency: picked, agencies }
}

/** Treść żądania i dostęp do agencji, którą wskazuje pole `agency`. */
export const guardAgencyBody = (b: Record<string, unknown>, roles?: AgencyRole[]) =>
  guardAgency(typeof b.company_id === 'string' ? b.company_id : null, b.agency, true, roles)

type AgencyTable = 'agency_candidates' | 'agency_orders' | 'agency_jobs' | 'agency_placements' | 'agency_timesheets'

/** Dostęp do wpisu z adresu: agencję bierzemy z samego wpisu (skierowania i godziny – z ich zamówienia). */
export async function guardAgencyRow(table: AgencyTable, id: string, roles?: AgencyRole[]): G<Guarded> {
  const g = await guardModuleRow('work_agency', table, id, true, 'hr', roles)
  if (g.error) return { error: g.error }
  const direct = table !== 'agency_placements' && table !== 'agency_timesheets'
  const [agencies, row] = await Promise.all([
    permittedAgencies(g.companyId, g.access),
    db()
      .from(table)
      .select(direct ? 'agency_id' : 'order:agency_orders!inner(agency_id)')
      .eq('company_id', g.companyId)
      .eq('id', id)
      .maybeSingle(),
  ])
  if (row.error) throw new Error(row.error.message)
  type A = { agency_id: string | null }
  const r = row.data as unknown as (A & { order?: undefined }) | { order: A } | null
  const own = r && (r.order ?? (r as A)).agency_id
  const agency = r && agencies.find(a => a.id === own)
  return agency ? { ...g, agency, agencies } : { error: notFound() }
}
