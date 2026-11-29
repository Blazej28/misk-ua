import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail, textToHtml } from '@/lib/email/send'
import { effectivePermissions } from '@/lib/team'
import { INSURANCE_POLICY_TYPE_LABELS, type InsurancePolicyType } from '@/lib/types'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { withCompany } from '@/lib/company-link'

/**
 * Przypomnienia o kończącej się polisie: 30 dni (miesiąc) i 7 dni (tydzień) przed datą końca.
 * Wołane z codziennego crona (/api/cron/daily). Każde przypomnienie idzie raz na polisę:
 * powiadomienie w aplikacji (dzwonek) oraz e-mail do osób z uprawnieniem „finance”, gdy e-mail jest skonfigurowany.
 * Zmiana daty końca polisy zeruje znaczniki (trasa PATCH), więc po przedłużeniu przypomnienia przyjdą znowu.
 */

export const POLICY_REMINDER_DAYS = { month: 30, week: 7 } as const
export type PolicyReminderKind = 'month' | 'week'

/** Dzisiejsza data w Polsce (YYYY-MM-DD). */
export function todayInPoland(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function daysUntil(endDate: string, today: string): number {
  return Math.round((Date.parse(endDate + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
}

/** Które przypomnienie należy wysłać dziś (albo null). */
export function dueReminder(
  p: { end_date: string; reminder_month_sent_at?: string | null; reminder_week_sent_at?: string | null },
  today: string,
): PolicyReminderKind | null {
  const d = daysUntil(p.end_date, today)
  if (d < 0) return null
  if (d <= POLICY_REMINDER_DAYS.week) return p.reminder_week_sent_at ? null : 'week'
  if (d <= POLICY_REMINDER_DAYS.month) return p.reminder_month_sent_at ? null : 'month'
  return null
}

function fmtDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

export function reminderMessage(
  p: { policy_number: string; policy_type: string; insurer_name: string; insured_object?: string | null; end_date: string; agent_name?: string | null; agent_phone?: string | null; agent_email?: string | null },
  today: string,
) {
  const d = daysUntil(p.end_date, today)
  const when = d === 0 ? 'dziś' : d === 1 ? 'jutro' : `za ${d} dni`
  const type = INSURANCE_POLICY_TYPE_LABELS[p.policy_type as InsurancePolicyType] ?? 'Polisa'
  const title = `Polisa kończy się ${when}: ${p.policy_number}`
  const agent = [p.agent_name, p.agent_phone, p.agent_email].filter(Boolean).join(', ')
  const body =
    `${type} nr ${p.policy_number} (${p.insurer_name})${p.insured_object ? `, dotyczy: ${p.insured_object}` : ''} ` +
    `kończy się ${fmtDate(p.end_date)} (${when}). Pomyśl o odnowieniu lub porównaj oferty.` +
    (agent ? ` Agent: ${agent}.` : '')
  return { title, body }
}

export async function financeEmails(companyId: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('role, permissions, users:user_id (email)')
    .eq('company_id', companyId)
  const emails = new Set<string>()
  for (const r of (data ?? []) as unknown as { role: string; permissions: string[] | null; users: { email: string } | null }[]) {
    if (r.users?.email && effectivePermissions(r.role, r.permissions).includes('finance')) emails.add(r.users.email)
  }
  return [...emails]
}

export async function runPolicyReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.parse(today + 'T12:00:00Z') + POLICY_REMINDER_DAYS.month * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('insurance_policies')
    .select('*')
    .neq('status', 'cancelled')
    .eq('reminders_enabled', true)
    .gte('end_date', today)
    .lte('end_date', limit)
    .limit(500)
  if (error) throw new Error(error.message)

  const out = { checked: (data ?? []).length, sent: 0, emailed: 0, email: emailConfigured() ? 'on' : 'off' }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()

  const moduleOff = await companiesWithModuleDisabled([...new Set((data ?? []).map(r => r.company_id as string))], 'insurance')
  for (const p of data ?? []) {
    if (deadline && Date.now() > deadline) break
    if (moduleOff.has(p.company_id as string)) continue
    const kind = dueReminder(p, today)
    if (!kind) continue
    const { title, body } = reminderMessage(p, today)
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: p.company_id,
      title,
      body,
      type: 'policy_reminder',
      status: 'unread',
      metadata: { policy_id: p.id, end_date: p.end_date, kind, link: '/client/insurance' },
    })
    if (insErr) {
      console.error('[policy-reminders] insert failed:', insErr.message)
      continue
    }
    const now = new Date().toISOString()
    // Przypomnienie tygodniowe zamyka też miesięczne (polisa dodana tuż przed końcem nie dostanie obu naraz)
    const stamp = kind === 'week' ? { reminder_week_sent_at: now, reminder_month_sent_at: p.reminder_month_sent_at ?? now } : { reminder_month_sent_at: now }
    await supabase.from('insurance_policies').update(stamp).eq('id', p.id)
    out.sent++

    if (emailConfigured()) {
      if (!emailCache.has(p.company_id)) emailCache.set(p.company_id, await financeEmails(p.company_id))
      const to = emailCache.get(p.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Zobacz polisy', url: withCompany(`${baseUrl}/client/insurance`, p.company_id) }) })
        if ('error' in res) console.error('[policy-reminders] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}

// ==================== POTWIERDZENIE PŁATNOŚCI ====================

/** Treść codziennego przypomnienia o brakującym potwierdzeniu płatności polisy. */
export function paymentReminderMessage(p: { policy_number: string; insurer_name: string; payment_due_date: string }, today: string) {
  const d = daysUntil(p.payment_due_date, today)
  const due = fmtDate(p.payment_due_date)
  if (d < 0) {
    return {
      title: `Minął termin: brak potwierdzenia płatności polisy ${p.policy_number}`,
      body: `Termin dołączenia potwierdzenia płatności polisy ${p.policy_number} (${p.insurer_name}) minął ${due}. Dołącz potwierdzenie przelewu z banku w „Moje polisy”.`,
      overdue: true,
    }
  }
  const left = d === 0 ? 'ostatni dzień' : d === 1 ? 'został 1 dzień' : `zostało ${d} dni`
  return {
    title: `Dołącz potwierdzenie płatności polisy ${p.policy_number} (${left})`,
    body: `Polisa ${p.policy_number} (${p.insurer_name}) nie ma jeszcze potwierdzenia płatności. Dołącz potwierdzenie przelewu z banku w „Moje polisy” do ${due} (${left}).`,
    overdue: false,
  }
}

/**
 * Codziennie, dopóki potwierdzenie nie zostanie dołączone: powiadomienie w aplikacji i e-mail (gdy skonfigurowany).
 * Dotyczy polis zapisanych z opcją „Dołączę później (do 7 dni)”; po terminie przypomnienie mówi, że termin minął.
 */
export async function runPaymentConfirmationReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('insurance_policies')
    .select('id, company_id, policy_number, insurer_name, payment_due_date, payment_reminder_sent_on')
    .is('payment_confirmation_url', null)
    .not('payment_due_date', 'is', null)
    .neq('status', 'cancelled')
    .or(`payment_reminder_sent_on.is.null,payment_reminder_sent_on.lt.${today}`)
    .limit(500)
  if (error) throw new Error(error.message)

  const out = { checked: (data ?? []).length, sent: 0, emailed: 0 }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()
  const moduleOff = await companiesWithModuleDisabled([...new Set((data ?? []).map(r => r.company_id as string))], 'insurance')
  for (const p of data ?? []) {
    if (deadline && Date.now() > deadline) break
    if (moduleOff.has(p.company_id as string)) continue
    const m = paymentReminderMessage(p, today)
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: p.company_id,
      title: m.title,
      body: m.body,
      type: 'policy_reminder',
      status: 'unread',
      metadata: { policy_id: p.id, kind: 'payment_confirmation', payment_due_date: p.payment_due_date, overdue: m.overdue, link: '/client/insurance' },
    })
    if (insErr) {
      console.error('[payment-confirmation-reminders] insert failed:', insErr.message)
      continue
    }
    await supabase.from('insurance_policies').update({ payment_reminder_sent_on: today }).eq('id', p.id)
    out.sent++
    if (emailConfigured()) {
      if (!emailCache.has(p.company_id)) emailCache.set(p.company_id, await financeEmails(p.company_id))
      const to = emailCache.get(p.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({ to, subject: m.title, text: m.body, html: textToHtml(m.body, { label: 'Dołącz potwierdzenie', url: withCompany(`${baseUrl}/client/insurance`, p.company_id) }) })
        if ('error' in res) console.error('[payment-confirmation-reminders] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}
