import type { SupabaseClient } from '@supabase/supabase-js'
import { localToUtc } from '@/lib/si-msk/reminders-core'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { addDaysIso, rangeLabel, type AbsenceSource, type PlannedAbsence } from './core'
import { AT } from './texts'

/**
 * Planowane nieobecności – zapis i odczyt (tabela planned_absences, migracja PL 306 / SK 113 / UA 270).
 * Wspólne dla panelu kalendarza, formularza, MiSKI i WhatsAppa. Plik identyczny w PL, SK i UA.
 */
export const TZ = COUNTRY.timeZone
const COLS = 'id, user_id, person_name, date_from, date_to, note, source, created_by, reminder_ids'

type Row = {
  id: string
  user_id: string | null
  person_name: string
  date_from: string
  date_to: string
  note: string | null
  source: AbsenceSource
  created_by: string | null
  reminder_ids?: string[] | null
}

const toAbsence = (r: Row): PlannedAbsence => ({
  id: r.id,
  userId: r.user_id,
  personName: r.person_name,
  from: String(r.date_from).slice(0, 10),
  to: String(r.date_to).slice(0, 10),
  note: r.note,
  source: r.source,
  createdBy: r.created_by,
})

/** Kto może usuwać cudze wpisy: właściciel, administrator, osoba z uprawnieniem Kadry, superadmin. */
export function canManageAll(a: { role: string | null; permissions: string[]; isSuperAdmin: boolean }): boolean {
  return a.isSuperAdmin || a.role === 'company_owner' || a.role === 'company_admin' || a.permissions.includes('hr')
}

export async function listAbsences(
  db: SupabaseClient,
  companyId: string,
  from: string,
  to: string,
  viewer?: { userId: string; manageAll: boolean },
): Promise<PlannedAbsence[]> {
  const { data, error } = await db
    .from('planned_absences')
    .select(COLS)
    .eq('company_id', companyId)
    .lte('date_from', to)
    .gte('date_to', from)
    .order('date_from')
    .limit(300)
  if (error) throw new Error(error.message)
  return ((data ?? []) as Row[]).map(r => {
    const a = toAbsence(r)
    if (viewer)
      a.canDelete = viewer.manageAll || a.createdBy === viewer.userId || (!!a.userId && a.userId === viewer.userId)
    return a
  })
}

/** Osoby z dostępem do firmy (do wyboru „Kto” w formularzu). */
export async function companyPeople(db: SupabaseClient, companyId: string): Promise<{ id: string; name: string }[]> {
  const { data } = await db
    .from('company_users')
    .select('user_id, role, users:user_id (name, email)')
    .eq('company_id', companyId)
    .limit(300)
  const out = new Map<string, string>()
  for (const r of (data ?? []) as unknown as {
    user_id: string
    role: string
    users: { name: string | null; email: string | null } | null
  }[]) {
    if (!r.user_id || out.has(r.user_id)) continue
    out.set(r.user_id, (r.users?.name || r.users?.email || '').trim() || '—')
  }
  return [...out].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}

export async function userName(db: SupabaseClient, userId: string): Promise<string> {
  const { data } = await db.from('users').select('name, email').eq('id', userId).maybeSingle()
  return String(data?.name || data?.email || '').trim() || '—'
}

/**
 * Nowa nieobecność + przypomnienia MiSKI dzień przed początkiem o 8:00 (osobie, która dodała, nieobecnej osobie
 * i właścicielom/administratorom firmy). Ten sam wpis drugi raz (osoba i daty) – zwraca istniejący.
 */
export async function createAbsence(
  db: SupabaseClient,
  r: {
    companyId: string
    userId: string | null
    personName: string
    from: string
    to: string
    note: string | null
    source: AbsenceSource
    createdBy: string
  },
): Promise<{ absence: PlannedAbsence; duplicate: boolean; reminded: boolean }> {
  let dup = db
    .from('planned_absences')
    .select(COLS)
    .eq('company_id', r.companyId)
    .eq('date_from', r.from)
    .eq('date_to', r.to)
  dup = r.userId ? dup.eq('user_id', r.userId) : dup.is('user_id', null).ilike('person_name', r.personName)
  const { data: existing } = await dup.limit(1).maybeSingle()
  if (existing) return { absence: toAbsence(existing as Row), duplicate: true, reminded: false }

  const { data, error } = await db
    .from('planned_absences')
    .insert({
      company_id: r.companyId,
      user_id: r.userId,
      person_name: r.personName,
      date_from: r.from,
      date_to: r.to,
      note: r.note,
      source: r.source,
      created_by: r.createdBy,
    })
    .select(COLS)
    .single()
  if (error) throw new Error(error.message)
  const absence = toAbsence(data as Row)

  // przypomnienie dzień wcześniej o 8:00 – tylko gdy ta chwila jeszcze nie minęła
  const at = localToUtc(addDaysIso(r.from, -1), '08:00', TZ)
  let reminded = false
  if (at && at.getTime() > Date.now()) {
    const { data: owners } = await db
      .from('company_users')
      .select('user_id')
      .eq('company_id', r.companyId)
      .in('role', ['company_owner', 'company_admin'])
      .limit(10)
    const who = [
      ...new Set([r.createdBy, r.userId, ...(owners ?? []).map(o => String(o.user_id))].filter(Boolean) as string[]),
    ]
    const text = AT.reminder(r.personName, rangeLabel(r.from, r.to)).slice(0, 300)
    const { data: rems } = await db
      .from('miska_reminders')
      .insert(who.map(u => ({ user_id: u, company_id: r.companyId, text, remind_at: at.toISOString(), link: null })))
      .select('id')
    const ids = (rems ?? []).map(x => String(x.id))
    if (ids.length) {
      reminded = true
      await db.from('planned_absences').update({ reminder_ids: ids }).eq('id', absence.id)
    }
  }
  return { absence, duplicate: false, reminded }
}

/** Usuwa wpis (i odwołuje jego przypomnienia). Zwraca usunięty wpis, żeby dało się go przywrócić („Cofnij”). */
export async function deleteAbsence(
  db: SupabaseClient,
  companyId: string,
  id: string,
  viewer: { userId: string; manageAll: boolean },
): Promise<PlannedAbsence | 'not_found' | 'forbidden'> {
  const { data } = await db.from('planned_absences').select(COLS).eq('company_id', companyId).eq('id', id).maybeSingle()
  if (!data) return 'not_found'
  const row = data as Row
  const a = toAbsence(row)
  if (!viewer.manageAll && a.createdBy !== viewer.userId && a.userId !== viewer.userId) return 'forbidden'
  const { error } = await db.from('planned_absences').delete().eq('id', id)
  if (error) throw new Error(error.message)
  const ids = row.reminder_ids ?? []
  if (ids.length) await db.from('miska_reminders').update({ status: 'cancelled' }).in('id', ids).eq('status', 'pending')
  return a
}
