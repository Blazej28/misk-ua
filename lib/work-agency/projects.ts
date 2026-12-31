import { round2 } from '@/lib/utils'
import {
  agencyPeople,
  clientKey,
  hourCost,
  orderMissing,
  takesWorkers,
  workerIssues,
  type AgencyData,
  type AgencyProject,
  type BoardRow,
  type Order,
} from './core'

/**
 * Projekty agencji (budowa, kopalnia, stocznia) – część czysta. Agencja prowadzi jeden projekt główny (np. „Tashir”),
 * a w środku ma osobne projekty: każdy z własną firmą, umową, warunkami, dokumentami i ludźmi. Noclegi też są
 * częściami projektu głównego, ale tylko do kosztów.
 */

/** Umowa albo dokument agencji (Moje dokumenty → Umowy) przypięty do projektu. */
export interface AgencyDoc {
  id: string
  project_id: string | null
  /** client – umowa z firmą; pozostałe to inne dokumenty */
  category: string
  title: string
  counterparty_name: string | null
  contract_number: string | null
  valid_to: string | null
  has_file: boolean
  /** Umowa wpisana w karcie projektu w „Projektach”: tu tylko do odczytu */
  readonly: boolean
}

export const AGENCY_PROJECT_KINDS = {
  site: 'Budowa',
  workplace: 'Zakład firmy (kopalnia, stocznia, magazyn, hala)',
  project: 'Inny projekt',
} as const

export const mainProject = (d: Pick<AgencyData, 'projects' | 'settings'>) =>
  d.projects.find(p => p.id === d.settings.project_id) ?? null

/** Projekty agencji (bez noclegów): trwające na górze, potem alfabetycznie. */
export function agencyProjects(d: Pick<AgencyData, 'projects' | 'settings'>): AgencyProject[] {
  const main = mainProject(d)
  if (!main) return []
  return d.projects
    .filter(p => p.parent_id === main.id && p.kind !== 'lodging')
    .sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || a.name.localeCompare(b.name, 'pl'))
}

const plDate = (d: string) => d.split('-').reverse().join('.')
const inDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export interface ProjectState {
  project: AgencyProject
  orders: Order[]
  documents: AgencyDoc[]
  /** Ważna umowa z firmą */
  contract: AgencyDoc | null
  /** Osoby skierowane tu dziś albo później */
  people: { id: string; name: string; order: Order; start: string; end: string | null; missing: string[] }[]
  /** Ile osób potrzeba w otwartych zamówieniach */
  needed: number
  /** Własna praca agencji: nie ma firmy ani umowy z firmą */
  own: boolean
  /** Czego brakuje, żeby projekt był w porządku */
  missing: string[]
}

export function projectState(d: AgencyData, project: AgencyProject, today: string): ProjectState {
  const orders = d.orders.filter(o => o.project_id === project.id)
  const open = orders.filter(o => o.status === 'new' || o.status === 'active')
  const documents = d.documents.filter(x => x.project_id === project.id)
  const own = !project.buyer_name && orders.length > 0 && orders.every(o => o.service === 'own')
  const byId = new Map(orders.map(o => [o.id, o]))
  const workers = new Map(agencyPeople(d).map(w => [w.id, w]))
  const people = d.placements
    .filter(p => byId.has(p.order_id) && (!p.end_date || p.end_date >= today) && workers.has(p.worker_id))
    .map(p => {
      const w = workers.get(p.worker_id)!
      return {
        id: w.id,
        name: `${w.first_name} ${w.last_name}`.trim(),
        order: byId.get(p.order_id)!,
        start: p.start_date,
        end: p.end_date,
        missing: workerIssues(w, today)
          .filter(i => !i.soft)
          .map(i => i.text),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))

  const contracts = documents.filter(x => x.category === 'client')
  const contract = contracts.find(x => !x.valid_to || x.valid_to >= today) ?? null
  const missing: string[] = []
  if (project.status === 'active') {
    if (!own) {
      if (!project.buyer_name) missing.push('firma')
      else if (!project.buyer_nip) missing.push('NIP firmy')
      const last = contracts
        .map(x => x.valid_to)
        .filter(Boolean)
        .sort()
        .at(-1)
      if (!contract) missing.push(last ? `umowa z firmą skończyła się ${plDate(last)}` : 'umowa z firmą')
      else if (contract.valid_to && contract.valid_to <= inDays(today, 30) && !contracts.some(x => !x.valid_to))
        missing.push(`umowa z firmą kończy się ${plDate(contract.valid_to)}`)
      if (project.terms?.payment_days == null) missing.push('termin płatności')
    }
    if (!project.terms || (['lodging', 'transport', 'clothing'] as const).some(k => !project.terms![k]))
      missing.push('kto zapewnia nocleg, dojazd i odzież')
    if (!open.length) missing.push('stanowiska i stawki')
    for (const o of open) {
      const other = !own && o.service !== 'own' && project.buyer_name && !sameClient(o, project)
      const m = [
        ...(other ? [`firma inna niż w projekcie (${o.client_name})`] : []),
        ...orderMissing(o).filter(x => x !== 'NIP firmy'),
      ]
      if (m.length) missing.push(`${o.job}: ${m.join(', ')}`)
    }
    const bad = people.filter(p => p.missing.length).length
    if (bad) missing.push(`dokumenty pracowników (${bad} os.)`)
  }
  return {
    project,
    orders,
    documents,
    contract,
    people,
    needed: open.filter(takesWorkers).reduce((s, o) => s + o.headcount, 0),
    own,
    missing,
  }
}

/** Miejsce pracy w liście wyboru i na tablicy: projekt przed firmą i stanowiskiem. */
export function orderLabel(o: Order, d: Pick<AgencyData, 'projects'>): string {
  const p = d.projects.find(x => x.id === o.project_id)
  const text = [o.client_name, o.job, o.city].filter(Boolean).join(', ')
  return p ? `${p.name}: ${text}` : text
}

/** Tablica podzielona na projekty: osoba jest tam, gdzie pracuje dziś albo zacznie najbliżej. Na końcu wolni ludzie. */
export function byProject(rows: BoardRow[], d: AgencyData, today: string) {
  const at = (r: BoardRow) => {
    const mine = d.placements
      .filter(p => p.worker_id === r.worker.id && (!p.end_date || p.end_date >= today))
      .sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
    if (!mine) return 'free'
    const o = d.orders.find(x => x.id === mine.order_id)
    return d.projects.some(p => p.id === o?.project_id) ? o!.project_id! : 'none'
  }
  const groups = new Map<string, BoardRow[]>()
  for (const r of rows) groups.set(at(r), [...(groups.get(at(r)) ?? []), r])
  const order = agencyProjects(d).map(p => p.id)
  const rank = (k: string) => (k === 'free' ? 1e6 : k === 'none' ? 1e5 : order.includes(k) ? order.indexOf(k) : 1e4)
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, list]) => ({
      key,
      name:
        key === 'free' ? 'Bez pracy' : key === 'none' ? 'Praca bez projektu' : d.projects.find(p => p.id === key)!.name,
      rows: list,
    }))
}

/** Ta sama firma: po NIP, a gdy którejś go brakuje, po nazwie. */
export function sameClient(o: Pick<Order, 'client_name' | 'client_nip'>, p: AgencyProject): boolean {
  const name = p.buyer_name ?? ''
  return o.client_nip && p.buyer_nip
    ? clientKey(o) === clientKey({ client_name: name, client_nip: p.buyer_nip })
    : clientKey({ ...o, client_nip: null }) === clientKey({ client_name: name, client_nip: null })
}

/** Ile agencji zostaje średnio z godziny w projekcie (stawki ważone liczbą osób w zamówieniach). */
export function leftPerHour(orders: Order[]): number | null {
  let sum = 0
  let n = 0
  for (const o of orders) {
    if (o.status !== 'new' && o.status !== 'active') continue
    const c = takesWorkers(o) ? hourCost(o) : null
    if (c?.left == null) continue
    sum += c.left * o.headcount
    n += o.headcount
  }
  return n ? round2(sum / n) : null
}
