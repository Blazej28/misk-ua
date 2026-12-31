import type { AgencyRole } from '@/lib/team'
import { NO_SETTINGS, type AgencyData, type Order } from './core'

/**
 * Co z agencji dostaje brygadzista i rekruter – część czysta. Pola, których rola nie potrzebuje, są puste już
 * w odpowiedzi serwera: brygadzista nie widzi żadnych stawek, rekruter nie widzi stawki firmy ani kosztów.
 */

const withoutMoney = (o: Order): Order => ({
  ...o,
  client_nip: null,
  contact_name: null,
  phone: null,
  email: null,
  client_rate: null,
  employer_pct: null,
  extra_cost: null,
  terms_on: null,
  notes: null,
})

/** Czy projekt należy do tej osoby (osoba bez węższej roli widzi wszystkie). */
export const ownProject = (agency: { projects: string[] } | undefined, projectId: string | null) =>
  !agency || (!!projectId && agency.projects.includes(projectId))

export function agencyView(d: AgencyData, agency: { role: AgencyRole; projects: string[] }): AgencyData {
  const main = d.settings.project_id
  const base: AgencyData = { ...d, documents: [], submitted: 0, role: agency.role, only: true, rest: null }
  const projects = (keep: (id: string) => boolean) =>
    d.projects
      .filter(p => p.id === main || keep(p.id))
      .map(p => ({ ...p, buyer_nip: null, terms: null, ...(p.id === main ? { buyer_name: null } : {}) }))
  if (agency.role === 'recruiter')
    return {
      ...base,
      orders: d.orders.filter(o => o.status === 'new' || o.status === 'active').map(withoutMoney),
      workers: [],
      projects: projects(() => true),
    }
  const orders = d.orders.filter(o => ownProject(agency, o.project_id))
  const ids = new Set(orders.map(o => o.id))
  const placements = d.placements.filter(p => ids.has(p.order_id))
  const people = new Set(placements.map(p => p.worker_id))
  return {
    ...base,
    settings: { ...NO_SETTINGS, project_id: main },
    candidates: [],
    orders: orders.map(o => ({ ...withoutMoney(o), worker_rate: null })),
    placements,
    workers: d.workers
      .filter(w => people.has(w.id))
      .map(({ id, first_name, last_name, active }) => ({
        id,
        first_name,
        last_name,
        active,
        phone: null,
        citizenship: null,
        stay_basis: null,
        stay_valid_until: null,
        work_basis: null,
        work_valid_until: null,
        medical_exam_valid_until: null,
        contract_end: null,
        contract_sign_status: null,
        documents: 0,
      })),
    projects: projects(id => agency.projects.includes(id)),
  }
}
