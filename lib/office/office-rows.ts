import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { resolveOfficeCompany } from './office-company-core'
import { otherOfficeUsers, ownersAmong, userMembershipsStrict } from './time-server'

/**
 * Klient obsługiwany przez dwa biura (audyt P3-04): opłata, opiekunowie, przypomnienia, statusy tablicy i zadania
 * należą do biura, które je zapisało (kolumna office_key: id firmy biura albo „user:<osoba>”). Drugie biuro ich nie
 * widzi i nie nadpisuje. Osoby jednego biura widzą wspólne wiersze, choć zapisała je inna osoba.
 */
export interface OfficeView {
  /** Klucz nowych wierszy tej osoby. */
  key: string
  /** Klucze biura tej osoby: wybrane biuro, ona sama, firmy, w których jest w zespole, biura, które liczą jej stawkę. */
  keys: Set<string>
  /** Firmy, w których osoba jest w zespole, ale nie jako księgowa (czyli nie klienci): ich właściciele to współpracownicy. */
  teams: string[]
  all: boolean
  office: string | null
  userId: string
  clientIds: string[]
}

export interface OfficeRow {
  office_key?: string | null
  updated_by?: string | null
  updated_at?: string | null
}

/** `clientIds` = klienci w zakresie osoby; `all` = superadmin (widzi wszystkie biura). */
export async function officeView(
  userId: string,
  clientIds: string[],
  opts: { requested?: string | null; all?: boolean } = {},
): Promise<OfficeView> {
  const [memberships, rates] = await Promise.all([
    userMembershipsStrict(userId),
    allRows<{ office_key: string }>(
      createServiceRoleClient().from('office_staff_rates').select('office_key').eq('user_id', userId),
      { key: ['office_key'] },
    ),
  ])
  if (rates.error) throw new Error(rates.error.message)
  const office = resolveOfficeCompany(memberships, opts.requested)
  const key = office ?? `user:${userId}`
  const served = new Set(memberships.filter(m => m.role.startsWith('accountant')).map(m => m.company_id))
  return {
    key,
    keys: new Set([
      key,
      `user:${userId}`,
      ...memberships.map(m => m.company_id),
      ...(rates.data ?? []).map(r => r.office_key),
    ]),
    teams: [...new Set(memberships.map(m => m.company_id))].filter(id => !served.has(id)),
    all: opts.all === true,
    office,
    userId,
    clientIds,
  }
}

/** Osoby z innego biura spośród podanych. */
export async function foreignPeople(view: OfficeView, people: (string | null | undefined)[]): Promise<Set<string>> {
  if (view.all) return new Set()
  const ids = [...new Set(people.filter((x): x is string => !!x))]
  const foreign = await otherOfficeUsers(view.office, view.userId, view.clientIds, ids)
  if (!foreign.size || !view.teams.length) return foreign
  // Właściciel firmy, w której ta osoba pracuje, to współpracownik, a nie inne biuro
  for (const id of await ownersAmong(view.teams, [...foreign])) foreign.delete(id)
  return foreign
}

/** Wiersze tego biura, najwyżej jeden na `idOf`: najpierw z kluczem wybranego biura, potem najnowszy. */
export async function officeRows<R extends OfficeRow>(
  view: OfficeView,
  rows: R[] | null | undefined,
  idOf: (r: R) => string,
): Promise<R[]> {
  const list = rows ?? []
  const mine = (r: R) => !r.office_key || view.keys.has(r.office_key)
  const foreign = await foreignPeople(
    view,
    list.filter(r => !mine(r)).map(r => r.updated_by),
  )
  const out = new Map<string, R>()
  for (const r of list) {
    if (!view.all && !mine(r) && (!r.updated_by || foreign.has(r.updated_by))) continue
    const cur = out.get(idOf(r))
    if (!cur || better(view, r, cur)) out.set(idOf(r), r)
  }
  return [...out.values()]
}

function better(view: OfficeView, a: OfficeRow, b: OfficeRow): boolean {
  const own = (r: OfficeRow) => (r.office_key === view.key ? 1 : 0)
  if (own(a) !== own(b)) return own(a) > own(b)
  return String(a.updated_at ?? '') > String(b.updated_at ?? '')
}
