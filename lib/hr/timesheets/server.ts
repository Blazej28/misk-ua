import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { sendPushToUser } from '@/lib/push/send'
import { effectivePermissions } from '@/lib/team'
import { TT } from './texts'
import type { WorkGroup } from './core'

/**
 * Dostęp do list godzin: Kadry (uprawnienie „hr”) widzą wszystkie grupy firmy, brygadzista tylko grupy,
 * w których jest wpisany w leader_user_ids (może mieć nawet rolę Pracownik). Reszta – 403.
 * `write: true` w trasach zmieniających listy: „Tylko podgląd” i zawieszone biuro nie przyjmują ani nie poprawiają list.
 */
export async function timesheetAccess(
  companyId: string | null | undefined,
  opts: { write?: boolean } = {},
): Promise<
  | { error: Response }
  | {
      error?: undefined
      access: CompanyAccess
      hr: boolean
      leaderGroupIds: string[]
    }
> {
  const g = await requireCompanyAccess(companyId, { ownOnly: true, module: 'hr', write: opts.write })
  if (g.error) return { error: g.error }
  const access = g.access
  const hr = access.isSuperAdmin || (!access.ownOnly && access.permissions.includes('hr'))
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('hr_work_groups')
    .select('id')
    .eq('company_id', companyId!)
    .contains('leader_user_ids', [access.user.id])
  if (error && !hr)
    return { error: jsonError(/does not exist|schema cache/i.test(error.message) ? 503 : 500, TT.errDb) }
  const leaderGroupIds = (data ?? []).map(r => r.id as string)
  if (!hr && !leaderGroupIds.length) return { error: jsonError(403, TT.errNoAccess) }
  return { access, hr, leaderGroupIds }
}

/** Czy osoba jest brygadzistą choć jednej grupy w firmie (menu „Listy godzin”); błąd = nie. */
export async function isForeman(companyId: string, userId: string): Promise<boolean> {
  try {
    const { data } = await createServiceRoleClient()
      .from('hr_work_groups')
      .select('id')
      .eq('company_id', companyId)
      .eq('active', true)
      .contains('leader_user_ids', [userId])
      .limit(1)
    return !!data?.length
  } catch {
    return false
  }
}

export async function loadGroup(companyId: string, groupId: string): Promise<WorkGroup | null> {
  const { data } = await createServiceRoleClient()
    .from('hr_work_groups')
    .select('id, company_id, name, leader_user_ids, worker_ids, active')
    .eq('company_id', companyId)
    .eq('id', groupId)
    .maybeSingle()
  return (data as WorkGroup | null) ?? null
}

export async function addEvent(opts: {
  timesheetId: string
  companyId: string
  action: 'saved' | 'submitted' | 'withdrawn' | 'accepted' | 'returned'
  user: { id: string; name?: string | null; email?: string | null }
  note?: string | null
}) {
  const { error } = await createServiceRoleClient()
    .from('hr_timesheet_events')
    .insert({
      timesheet_id: opts.timesheetId,
      company_id: opts.companyId,
      action: opts.action,
      user_id: opts.user.id,
      user_name: opts.user.name || opts.user.email || null,
      note: opts.note || null,
    })
  if (error) console.error('[timesheets] historia:', error.message)
}

/** Osoby z Kadrami w firmie (do pusha o liście do przyjęcia). */
async function hrUserIds(companyId: string): Promise<string[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id, role, permissions')
    .eq('company_id', companyId)
  return [
    ...new Set(
      (data ?? [])
        .filter(m => effectivePermissions(m.role as string, m.permissions as string[] | null).includes('hr'))
        .map(m => m.user_id as string),
    ),
  ]
}

/**
 * Powiadomienie o kroku listy: dzwonek w aplikacji firmy (Kadry) i push na telefon – przy wysłaniu do Kadr
 * dla osób z Kadrami, przy zwrocie i przyjęciu dla brygadzistów grupy. Błędy tylko logujemy.
 */
export async function notifyTimesheet(opts: {
  companyId: string
  timesheetId: string
  kind: 'submitted' | 'returned' | 'accepted'
  title: string
  body: string
  leaderIds: string[]
}) {
  try {
    const supabase = createServiceRoleClient()
    const link = `/hr/listy-godzin?lista=${opts.timesheetId}`
    if (opts.kind === 'submitted') {
      const { error } = await supabase.from('client_notifications').insert({
        company_id: opts.companyId,
        title: opts.title,
        body: opts.body,
        type: 'system',
        status: 'unread',
        metadata: { kind: 'hr_timesheet', timesheet_id: opts.timesheetId, link },
      })
      if (error) console.error('[timesheets] powiadomienie:', error.message)
    }
    const ids = opts.kind === 'submitted' ? await hrUserIds(opts.companyId) : opts.leaderIds
    await Promise.all(
      ids.map(id =>
        sendPushToUser(id, {
          title: opts.title,
          body: opts.body.split('\n')[0] || opts.title,
          url: link,
          companyId: opts.companyId,
          tag: `timesheet-${opts.timesheetId}`,
        }).catch(() => 0),
      ),
    )
  } catch (e) {
    console.error('[timesheets] powiadomienie:', (e as Error).message)
  }
}
