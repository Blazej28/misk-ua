/**
 * Zarządzanie biurem → „Zespół i obciążenie” (/biuro/zespol): ilu klientów i ile spraw ma każda osoba z biura.
 * Klient należy do osoby, gdy jest jego opiekunem na Tablicy statusów (office_client_settings.accountant_user_id).
 * Liczby, nie treść: bez nazw zadań i bez kwot.
 */
import { obligationTasks, type ObligationRow } from '@/lib/moj-dzien/core'

/** Administrator biura (konto, które założyło biuro) albo superadmin. */
export const isOfficeAdminRole = (role: string | null | undefined) =>
  role === 'accountant_admin' || role === 'super_admin'

export interface TeamPerson {
  id: string
  name: string
  roles: string[]
}

export interface TeamTask {
  assignee_id: string | null
  due_date: string | null
}

export interface TeamReview {
  reviewer_id: string
  requested_by: string
  status: string
}

export interface TeamRow {
  /** null = klienci bez opiekuna */
  id: string | null
  name: string
  clients: number
  /** Podatki i ZUS klientów z terminem w ciągu 5 dni roboczych albo po terminie: niewysłane klientowi */
  toSend: number
  /** …wysłane, a klient jeszcze nie zapłacił */
  unpaid: number
  /** Z tego po terminie (wysyłka albo zapłata) */
  overdue: number
  tasksOpen: number
  tasksOverdue: number
  /** Druga para oczu: pliki czekające na sprawdzenie przez tę osobę */
  reviewsWaiting: number
  /** …i pliki tej osoby odesłane „Do poprawy” */
  reviewsToFix: number
}

export function teamLoad(input: {
  staff: TeamPerson[]
  companyIds: string[]
  owners: { company_id: string; accountant_user_id: string | null }[]
  obligations: ObligationRow[]
  tasks: TeamTask[]
  reviews: TeamReview[]
  today: string
}): TeamRow[] {
  const { staff, companyIds, today } = input
  const staffIds = new Set(staff.map(s => s.id))
  const ownerOf = new Map<string, string>()
  for (const o of input.owners)
    if (o.accountant_user_id && staffIds.has(o.accountant_user_id)) ownerOf.set(o.company_id, o.accountant_user_id)

  const empty = (id: string | null, name: string): TeamRow => ({
    id,
    name,
    clients: 0,
    toSend: 0,
    unpaid: 0,
    overdue: 0,
    tasksOpen: 0,
    tasksOverdue: 0,
    reviewsWaiting: 0,
    reviewsToFix: 0,
  })
  const rows = new Map<string | null, TeamRow>(staff.map(s => [s.id, empty(s.id, s.name)]))
  const none = empty(null, 'Bez opiekuna')
  const rowOfCompany = (cid: string) => rows.get(ownerOf.get(cid) ?? null) ?? none

  const known = new Set(companyIds)
  for (const cid of known) rowOfCompany(cid).clients++

  const deadlines = obligationTasks(
    input.obligations.filter(o => known.has(o.company_id)),
    new Map(),
    today,
  )
  for (const t of deadlines) {
    const r = rowOfCompany(t.company_id!)
    if (t.kind === 'deadline') r.toSend++
    else r.unpaid++
    if (t.due && t.due < today) r.overdue++
  }

  for (const t of input.tasks) {
    const r = t.assignee_id ? rows.get(t.assignee_id) : undefined
    if (!r) continue
    r.tasksOpen++
    if (t.due_date && t.due_date < today) r.tasksOverdue++
  }

  for (const v of input.reviews) {
    if (v.status === 'requested') {
      const r = rows.get(v.reviewer_id)
      if (r) r.reviewsWaiting++
    } else if (v.status === 'changes') {
      const r = rows.get(v.requested_by)
      if (r) r.reviewsToFix++
    }
  }

  const out = [...rows.values()].sort(
    (a, b) => b.overdue + b.tasksOverdue - (a.overdue + a.tasksOverdue) || a.name.localeCompare(b.name, 'pl'),
  )
  return none.clients || none.toSend || none.unpaid ? [...out, none] : out
}
