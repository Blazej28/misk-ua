import { createServiceRoleClient } from '@/lib/supabase/server'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { monthRange } from '@/lib/months'
import { officeClientTime } from './time-scope'
import type { TimeApproval } from './time-approvals-core'

/**
 * Godziny z licznika zatwierdzone do faktury (tabela office_time_approvals, migracja 492). Czas liczony sam w programie
 * trafia na fakturę biura dopiero po zatwierdzeniu miesiąca klienta przez Właściciela / Administratora biura.
 */

/** Zatwierdzenia biura dla klientów w podanych miesiącach. Błąd bazy to wyjątek, a nie „niezatwierdzone”. */
export async function officeApprovals(office: string, clients: string[], months: string[]): Promise<TimeApproval[]> {
  if (!clients.length || !months.length) return []
  const { data, error } = await rowsIn(
    clients,
    part =>
      createServiceRoleClient()
        .from('office_time_approvals')
        .select('company_id, month, minutes, tracked_minutes, approved_at')
        .eq('office_id', office)
        .in('month', months)
        .in('company_id', part),
    { key: ['company_id', 'month'] },
  )
  if (error) throw new Error(`Zatwierdzony czas: ${error.message}`)
  return data as TimeApproval[]
}

/** Dane do okna „Czas w programie do faktury”: ile naliczył licznik (razem i na osobę) i co jest zatwierdzone. */
export async function approvalView(office: string, client: string, month: string) {
  const { from, to } = monthRange(month)
  const [time, [approval]] = await Promise.all([
    officeClientTime(office, client, from, to),
    officeApprovals(office, [client], [month]),
  ])
  const ids = Object.keys(time.autoByUser)
  const names = new Map<string, string>()
  if (ids.length) {
    const { data, error } = await createServiceRoleClient().from('users').select('id, name, email').in('id', ids)
    if (error) throw new Error(error.message)
    for (const u of data ?? []) names.set(u.id as string, (u.name as string) || (u.email as string))
  }
  return {
    month,
    tracked_minutes: Math.round(time.autoSeconds / 60),
    people: ids
      .map(id => ({ name: names.get(id) || 'Bez nazwy', minutes: Math.round(time.autoByUser[id] / 60) }))
      .sort((a, b) => b.minutes - a.minutes),
    approval: approval ?? null,
  }
}
