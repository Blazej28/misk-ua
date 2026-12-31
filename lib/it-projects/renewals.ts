import { outOfTime } from '@/lib/cron/partial'
import { demoCompanySet } from '@/lib/demo/guard'
import { daysUntil, todayInPoland } from '@/lib/insurance/status'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Projekty informatyczne: przypomnienie w dzwonku, że kończy się domena, klucz albo inna usługa z datą „Odnowienie”.
 * 30, 7 i 1 dzień wcześniej, każde raz na datę odnowienia (sprawdzane w client_notifications, bez osobnej tabeli).
 */
export const RENEWAL_STAGES = [1, 7, 30] as const
export type RenewalStage = (typeof RENEWAL_STAGES)[number]

/** Najbliższy próg na dziś: pominięty dzień zadania nie gubi przypomnienia; po terminie i dalej niż 30 dni = null. */
export function renewalStage(renewalDate: string, today: string): RenewalStage | null {
  const d = daysUntil(renewalDate, today)
  return d < 0 ? null : (RENEWAL_STAGES.find(s => d <= s) ?? null)
}

export function renewalMessage(s: { name: string; renewal_date: string }, projectName: string, today: string) {
  const d = daysUntil(s.renewal_date, today)
  const when = d === 0 ? 'dziś' : d === 1 ? 'jutro' : `za ${d} dni`
  const [y, m, day] = s.renewal_date.split('-')
  return {
    title: `Odnowienie ${when}: ${s.name}`,
    body: `Projekt „${projectName}”: ${s.name}, termin odnowienia ${day}.${m}.${y} (${when}). Po odnowieniu wpisz nową datę w „Usługi i koszty”.`,
  }
}

interface RenewalRow {
  id: string
  company_id: string
  project_id: string
  name: string
  renewal_date: string
  projects: { name: string }
}

export async function runRenewalReminders(deadline: number, today = todayInPoland()) {
  const db = createServiceRoleClient()
  const last = new Date(`${today}T12:00:00Z`)
  last.setUTCDate(last.getUTCDate() + 30)
  const { data, error } = await allRows(
    db
      .from('project_services')
      .select(
        'id, company_id, project_id, name, renewal_date, projects!inner(name, status), companies!inner(deleted_at)',
      )
      .eq('status', 'active')
      .eq('projects.status', 'active')
      .is('companies.deleted_at', null)
      .gte('renewal_date', today)
      .lte('renewal_date', last.toISOString().slice(0, 10))
      .order('renewal_date'),
  )
  if (error) throw new Error(error.message)
  const all = (data ?? []) as unknown as RenewalRow[]
  const demo = await demoCompanySet(all.map(s => s.company_id))
  const list = all.filter(s => !demo.has(s.company_id))
  const out = { due: list.length, notified: 0, failed: 0 }
  for (let i = 0; i < list.length; i++) {
    if (outOfTime(deadline, 'przypomnienia o odnowieniu usług', list.length - i)) break
    const s = list[i]
    const stage = renewalStage(s.renewal_date, today)
    if (!stage) continue
    const key = { service_id: s.id, renewal_date: s.renewal_date, stage }
    const sent = await db
      .from('client_notifications')
      .select('id')
      .eq('company_id', s.company_id)
      .eq('type', 'reminder')
      .contains('metadata', key)
      .limit(1)
    if (!sent.error && sent.data?.length) continue
    const saved = sent.error
      ? sent
      : await db.from('client_notifications').insert({
          company_id: s.company_id,
          ...renewalMessage(s, s.projects.name, today),
          type: 'reminder',
          status: 'unread',
          metadata: { ...key, link: `/invoices/projects/${s.project_id}`, project_id: s.project_id },
        })
    if (saved.error) {
      console.error('[projekty-it] przypomnienie o odnowieniu:', saved.error.message)
      out.failed++
    } else out.notified++
  }
  return out
}
