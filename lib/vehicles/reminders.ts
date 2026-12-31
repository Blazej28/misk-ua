import { outOfTime } from '@/lib/cron/partial'
import { chunks, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { fleetEmails, todayInPoland } from '@/lib/insurance/reminders'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { daysBetween, formatRegistration, lastOdometer, oilStatus, type Vehicle } from './core'
import { withCompany } from '@/lib/company-link'

/**
 * Przypomnienia o autach (codzienny cron, jak przy polisach): dzwonek w aplikacji + e-mail do osób z „finance”.
 * - przegląd: 30 i 7 dni przed terminem (nowa data przeglądu zeruje znaczniki),
 * - olej: raz, gdy zostało ≤1000 km albo ≤30 dni do wymiany (wpis wymiany oleju zeruje znacznik).
 */

export function dueInspectionReminder(
  v: Pick<Vehicle, 'inspection_due_date' | 'inspection_reminder_month_sent_at' | 'inspection_reminder_week_sent_at'>,
  today: string,
): 'month' | 'week' | null {
  if (!v.inspection_due_date) return null
  const d = daysBetween(today, v.inspection_due_date)
  if (d < 0) return null
  if (d <= 7) return v.inspection_reminder_week_sent_at ? null : 'week'
  if (d <= 30) return v.inspection_reminder_month_sent_at ? null : 'month'
  return null
}

const pl = (iso: string) => iso.split('-').reverse().join('.')
const km = (n: number) => n.toLocaleString(APP_LOCALE)

export async function runVehicleReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const data = await fetchAllByKey((after, size) => {
    const q = supabase
      .from('vehicles')
      .select('*')
      .is('archived_at', null)
      .eq('reminders_enabled', true)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  // Firmy z wyłączonym modułem Pojazdy nie dostają przypomnień
  const all = data as unknown as Vehicle[]
  const off = await companiesWithModuleDisabled([...new Set(all.map(v => v.company_id))], 'vehicles')
  const vehicles = all.filter(v => !off.has(v.company_id))
  const out = { checked: vehicles.length, inspection: 0, oil: 0, emailed: 0 }
  if (vehicles.length === 0) return out
  const evs: { id: string; vehicle_id: string; odometer: number; status: string }[] = []
  for (const part of chunks(vehicles.map(v => v.id)))
    evs.push(
      ...(await fetchAllByKey<(typeof evs)[number]>((after, size) => {
        const q = supabase
          .from('vehicle_events')
          .select('id, vehicle_id, odometer, status')
          .in('vehicle_id', part)
          .not('odometer', 'is', null)
          .order('id')
          .limit(size)
        return after ? q.gt('id', after) : q
      }, 'id')),
    )
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emails = new Map<string, string[]>()

  const notify = async (v: Vehicle, title: string, body: string, kind: string) => {
    const { error: e } = await supabase.from('client_notifications').insert({
      company_id: v.company_id,
      title,
      body,
      type: 'vehicle_reminder',
      status: 'unread',
      metadata: { vehicle_id: v.id, kind, link: `/client/vehicles/${v.id}` },
    })
    if (e) {
      console.error('[vehicle-reminders] insert failed:', e.message)
      return false
    }
    if (emailConfigured()) {
      if (!emails.has(v.company_id)) emails.set(v.company_id, await fleetEmails(v.company_id))
      const to = emails.get(v.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({
          to,
          subject: title,
          text: body,
          html: notificationEmailHtml(title, body, {
            label: 'Zobacz auto',
            url: withCompany(`${baseUrl}/client/vehicles/${v.id}`, v.company_id),
          }),
        })
        if (!('error' in res)) out.emailed++
      }
    }
    return true
  }

  for (const [i, v] of vehicles.entries()) {
    if (outOfTime(deadline, 'przypomnienia o autach', vehicles.length - i)) break
    const reg = formatRegistration(v.registration)
    const name = [reg, v.make, v.model].filter(Boolean).join(' ')
    const insp = dueInspectionReminder(v, today)
    if (insp) {
      const d = daysBetween(today, v.inspection_due_date!)
      const when = d === 0 ? 'dziś' : d === 1 ? 'jutro' : `za ${d} dni`
      const ok = await notify(
        v,
        `Przegląd auta ${reg} ${when}`,
        `Termin badania technicznego auta ${name} mija ${pl(v.inspection_due_date!)} (${when}). Umów stację kontroli pojazdów, a po przeglądzie wpisz nowy termin w „Pojazdy”.`,
        `inspection_${insp}`,
      )
      if (ok) {
        const now = new Date().toISOString()
        const stamp =
          insp === 'week'
            ? {
                inspection_reminder_week_sent_at: now,
                inspection_reminder_month_sent_at: v.inspection_reminder_month_sent_at ?? now,
              }
            : { inspection_reminder_month_sent_at: now }
        await supabase.from('vehicles').update(stamp).eq('id', v.id)
        out.inspection++
      }
    }
    if (!v.oil_reminder_sent_at) {
      const odo = lastOdometer(
        v,
        ((evs ?? []) as { vehicle_id: string; odometer: number | null; status: 'draft' | 'done' }[]).filter(
          e => e.vehicle_id === v.id,
        ),
      )
      const oil = oilStatus(v, odo, today)
      if (oil.state === 'soon' || oil.state === 'overdue') {
        const parts: string[] = []
        if (oil.kmLeft !== null)
          parts.push(
            oil.kmLeft > 0
              ? `zostało ${km(oil.kmLeft)} km (wymiana przy ${km(oil.dueKm!)} km)`
              : `przekroczono o ${km(-oil.kmLeft)} km`,
          )
        if (oil.dueDate) parts.push(`termin ${pl(oil.dueDate)}`)
        const ok = await notify(
          v,
          oil.state === 'overdue' ? `Wymiana oleju po terminie: ${reg}` : `Zbliża się wymiana oleju: ${reg}`,
          `Auto ${name}, przebieg ${km(odo)} km: ${parts.join(', ')}. Po wymianie dodaj wpis „Wymiana oleju” w „Pojazdy”.`,
          'oil',
        )
        if (ok) {
          await supabase.from('vehicles').update({ oil_reminder_sent_at: new Date().toISOString() }).eq('id', v.id)
          out.oil++
        }
      }
    }
  }
  return out
}
