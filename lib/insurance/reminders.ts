import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/guard'
import { effectivePermissions } from '@/lib/team'
import { INSURANCE_POLICY_TYPE_LABELS, type InsurancePolicy, type InsurancePolicyType } from '@/lib/types'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { withCompany } from '@/lib/company-link'
import { daysUntil, todayInPoland } from './status'

/**
 * Przypomnienia o polisach (cron /api/cron/polisy, kilka razy dziennie):
 * - o końcu polisy: 30 dni (miesiąc) i 7 dni (tydzień) przed datą końca, każde raz na okres polisy,
 * - o brakującym potwierdzeniu płatności („Dołączę później”): raz dziennie, aż zostanie dołączone.
 * Kolejka policy_reminder_outbox (migracja 483) pilnuje, żeby każde poszło dokładnie raz: najpierw powiadomienia
 * w aplikacji (dzwonek), potem e-maile do osób z uprawnieniem „fleet”, ponawiane niezależnie od dzwonka.
 */

export { daysUntil, todayInPoland }

export const POLICY_REMINDER_DAYS = { month: 30, week: 7 } as const
export type PolicyReminderKind = 'month' | 'week'

/** Rodzaj przypomnienia o końcu polisy właściwy na dziś (albo null). */
export function reminderKind(endDate: string, today: string): PolicyReminderKind | null {
  const d = daysUntil(endDate, today)
  if (d < 0) return null
  if (d <= POLICY_REMINDER_DAYS.week) return 'week'
  return d <= POLICY_REMINDER_DAYS.month ? 'month' : null
}

function fmtDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

export function reminderMessage(
  p: {
    policy_number: string
    policy_type: string
    insurer_name: string
    insured_object?: string | null
    end_date: string
    agent_name?: string | null
    agent_phone?: string | null
    agent_email?: string | null
  },
  today: string,
) {
  const d = daysUntil(p.end_date, today)
  const when = d === 0 ? 'сьогодні' : d === 1 ? 'завтра' : `через ${d} дн.`
  const type = INSURANCE_POLICY_TYPE_LABELS[p.policy_type as InsurancePolicyType] ?? 'Поліс'
  const title = `Поліс закінчується ${when}: ${p.policy_number}`
  const agent = [p.agent_name, p.agent_phone, p.agent_email].filter(Boolean).join(', ')
  const body =
    `${type} № ${p.policy_number} (${p.insurer_name})${p.insured_object ? `, об’єкт: ${p.insured_object}` : ''} ` +
    `закінчується ${fmtDate(p.end_date)} (${when}). Подумайте про поновлення або порівняйте пропозиції.` +
    (agent ? ` Agent: ${agent}.` : '')
  return { title, body }
}

export async function fleetEmails(companyId: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('role, permissions, users:user_id (email)')
    .eq('company_id', companyId)
  const emails = new Set<string>()
  for (const r of (data ?? []) as unknown as {
    role: string
    permissions: string[] | null
    users: { email: string } | null
  }[]) {
    if (r.users?.email && effectivePermissions(r.role, r.permissions).includes('fleet')) emails.add(r.users.email)
  }
  return [...emails]
}

/** Treść codziennego przypomnienia o brakującym potwierdzeniu płatności polisy. */
export function paymentReminderMessage(
  p: { policy_number: string; insurer_name: string; payment_due_date: string },
  today: string,
) {
  const d = daysUntil(p.payment_due_date, today)
  const due = fmtDate(p.payment_due_date)
  if (d < 0) {
    return {
      title: `Строк минув: немає підтвердження оплати поліса ${p.policy_number}`,
      body: `Строк додавання підтвердження оплати поліса ${p.policy_number} (${p.insurer_name}) минув ${due}. Додайте підтвердження переказу з банку в «Мої поліси».`,
      overdue: true,
    }
  }
  const left = d === 0 ? 'останній день' : d === 1 ? 'залишився 1 день' : `залишилося ${d} дн.`
  return {
    title: `Додайте підтвердження оплати поліса ${p.policy_number} (${left})`,
    body: `Поліс ${p.policy_number} (${p.insurer_name}) ще не має підтвердження оплати. Додайте підтвердження переказу з банку в «Мої поліси» до ${due} (${left}).`,
    overdue: false,
  }
}

interface OutboxRow {
  id: string
  policy_id: string
  company_id: string
  kind: PolicyReminderKind | 'payment_confirmation'
  period: string
  email_attempts: number
  lease_token: string
}

type ReminderPolicy = Pick<
  InsurancePolicy,
  | 'id'
  | 'status'
  | 'policy_number'
  | 'policy_type'
  | 'insurer_name'
  | 'insured_object'
  | 'end_date'
  | 'agent_name'
  | 'agent_phone'
  | 'agent_email'
  | 'reminders_enabled'
  | 'payment_due_date'
  | 'payment_confirmation_url'
>

/** Treść przypomnienia z kolejki według stanu polisy na teraz; null = już nieaktualne (odnowiona, opłacona, anulowana…). */
export function outboxMessage(row: Pick<OutboxRow, 'kind' | 'period'>, p: ReminderPolicy | undefined, today: string) {
  if (!p || p.status === 'cancelled') return null
  if (row.kind === 'payment_confirmation') {
    if (row.period !== today || p.payment_confirmation_url || !p.payment_due_date) return null
    const m = paymentReminderMessage({ ...p, payment_due_date: p.payment_due_date }, today)
    return {
      title: m.title,
      body: m.body,
      button: 'Додати підтвердження',
      metadata: { payment_due_date: p.payment_due_date, overdue: m.overdue },
    }
  }
  if (!p.reminders_enabled || row.period !== p.end_date || reminderKind(p.end_date, today) !== row.kind) return null
  return { ...reminderMessage(p, today), button: 'Zobacz polisy', metadata: { end_date: p.end_date } }
}

const BATCH = 100
const PARALLEL_BELLS = 10
const MAX_EMAIL_ATTEMPTS = 6

export async function runPolicyReminders(deadline: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const fail = (error: { message: string } | null) => {
    if (error) throw new Error(error.message)
  }
  const queued = await supabase.rpc('policy_reminders_enqueue', { p_today: today })
  fail(queued.error)

  const out = { queued: Number(queued.data ?? 0), sent: 0, emailed: 0, skipped: 0 }
  let bellErrors = 0
  let emailErrors = 0

  /** Kolejne paczki jednej fazy z aktualnymi danymi polis, aż kolejka będzie pusta albo skończy się czas. */
  async function* batches(phase: 'bell' | 'email') {
    while (Date.now() < deadline) {
      const claimed = await supabase.rpc('policy_reminders_claim', { p_phase: phase, p_limit: BATCH })
      fail(claimed.error)
      const rows = (claimed.data ?? []) as OutboxRow[]
      if (!rows.length) return
      const [{ data, error }, moduleOff] = await Promise.all([
        supabase
          .from('insurance_policies')
          .select(
            'id, status, policy_number, policy_type, insurer_name, insured_object, end_date, agent_name, agent_phone, agent_email, reminders_enabled, payment_due_date, payment_confirmation_url',
          )
          .in(
            'id',
            rows.map(r => r.policy_id),
          ),
        companiesWithModuleDisabled([...new Set(rows.map(r => r.company_id))], 'insurance'),
      ])
      fail(error)
      const byId = new Map(((data ?? []) as ReminderPolicy[]).map(p => [p.id, p]))
      yield rows.map(row => ({
        row,
        message: moduleOff.has(row.company_id) ? null : outboxMessage(row, byId.get(row.policy_id), today),
      }))
    }
  }

  for await (const batch of batches('bell')) {
    for (let i = 0; i < batch.length && Date.now() < deadline; i += PARALLEL_BELLS) {
      await Promise.all(
        batch.slice(i, i + PARALLEL_BELLS).map(async ({ row, message }) => {
          if (!message) {
            // Nieaktualne albo moduł wyłączony: wiersz znika, a gdy znów będzie należne, kolejka doda je ponownie
            await supabase.from('policy_reminder_outbox').delete().eq('id', row.id).eq('lease_token', row.lease_token)
            out.skipped++
            return
          }
          const { data, error } = await supabase.rpc('policy_reminder_deliver', {
            p_id: row.id,
            p_lease: row.lease_token,
            p_title: message.title,
            p_body: message.body,
            p_metadata: { policy_id: row.policy_id, kind: row.kind, link: '/client/insurance', ...message.metadata },
          })
          if (error) {
            console.error('[policy-reminders] bell failed:', error.message)
            bellErrors++
          } else if (data) out.sent++
        }),
      )
    }
  }

  if (emailConfigured()) {
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
    const emailCache = new Map<string, string[]>()
    for await (const batch of batches('email')) {
      for (const { row, message } of batch) {
        if (Date.now() >= deadline) break
        const finish = async (values: Record<string, unknown>) => {
          const { error } = await supabase
            .from('policy_reminder_outbox')
            .update(values)
            .eq('id', row.id)
            .eq('lease_token', row.lease_token)
          if (error) console.error('[policy-reminders] email status not saved:', error.message)
        }
        if (message && !emailCache.has(row.company_id))
          emailCache.set(row.company_id, await fleetEmails(row.company_id))
        const to = emailCache.get(row.company_id) ?? []
        if (!message || !to.length) {
          await finish({ email_status: 'skipped' })
          continue
        }
        const res = await sendEmail({
          to,
          subject: message.title,
          text: message.body,
          html: notificationEmailHtml(message.title, message.body, {
            label: message.button,
            url: withCompany(`${baseUrl}/client/insurance`, row.company_id),
          }),
          // Przerwanie między wysyłką a zapisem statusu: ponowienie tego samego dnia nie wyśle drugiego e-maila
          idempotencyKey: `polisa-${row.id}-${today}`,
        })
        if (!('error' in res)) {
          await finish({ email_status: 'sent', email_attempts: row.email_attempts + 1, last_error: null })
          out.emailed++
        } else if (res.error === DEMO_BLOCKED_MESSAGE) await finish({ email_status: 'skipped' })
        else {
          // Dzierżawa zostaje do wygaśnięcia, więc ponowi dopiero następny przebieg
          console.error('[policy-reminders] email failed:', res.error)
          const attempts = row.email_attempts + 1
          await finish({
            email_attempts: attempts,
            last_error: res.error,
            ...(attempts >= MAX_EMAIL_ATTEMPTS ? { email_status: 'failed' } : {}),
          })
          emailErrors++
        }
      }
    }
  }

  // Zaległości: `error` zapisuje się przy zadaniu „polisy” w panelu superadmina (/nimda/bledy)
  const left = await supabase
    .from('policy_reminder_outbox')
    .select('id', { count: 'exact', head: true })
    .is('notified_at', null)
  fail(left.error)
  const problems = [
    left.count ? `niewysłane powiadomienia: ${left.count}` : null,
    bellErrors ? `błędy zapisu powiadomień: ${bellErrors}` : null,
    emailErrors ? `nieudane e-maile: ${emailErrors}` : null,
  ].filter(Boolean)
  return { ...out, ...(problems.length ? { error: `Przypomnienia o polisach – ${problems.join(', ')}` } : {}) }
}
