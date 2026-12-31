/**
 * Przypomnienia o delegowaniu za granicę (cron dzienny): koniec A1 przed końcem wyjazdu (30/14/7 dni)
 * i brak A1 albo zgłoszenia na 7 dni przed wyjazdem. Dzwonek + e-mail do osób z uprawnieniem Kadry.
 */
import { outOfTime } from '@/lib/cron/partial'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { todayInPoland } from './today'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { withCompany } from '@/lib/company-link'
import { hrEmails } from '@/lib/hr/attendance/reminders'
import { tierStamp } from '@/lib/hr/documents/tiers'
import {
  A1_REMINDER_COLS,
  START_REMINDER_DAYS,
  a1Deadline,
  dueA1Reminder,
  dueStartReminder,
  isA1Country,
  type PostingRow,
} from './core'
import { A1_APPLIES, REMINDER, declarationRequired, hostRule } from './posting-texts'

type Row = PostingRow & { company_id: string; person_name: string; sector: string | null }

export async function runPostingReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const horizon = new Date(Date.parse(today + 'T12:00:00Z') + 31 * 86_400_000).toISOString().slice(0, 10)
  const soon = new Date(Date.parse(today + 'T12:00:00Z') + START_REMINDER_DAYS * 86_400_000).toISOString().slice(0, 10)
  let rows: Row[]
  try {
    rows = (await fetchAllByKey((after, size) => {
      const q = supabase
        .from('hr_postings')
        .select(
          'id, company_id, person_name, host_country, kind, sector, start_date, end_date, a1_status, a1_valid_from, a1_valid_until, declaration_status, a1_reminder_month_sent_at, a1_reminder_2w_sent_at, a1_reminder_week_sent_at, start_reminder_sent_at',
        )
        .gte('end_date', today)
        .or(
          `and(a1_valid_until.gte.${today},a1_valid_until.lte.${horizon}),and(start_date.gte.${today},start_date.lte.${soon},start_reminder_sent_at.is.null)`,
        )
        .order('id')
        .limit(size)
      return after ? q.gt('id', after) : q
    }, 'id')) as unknown as Row[]
  } catch (e) {
    return { skipped: (e as Error).message }
  }
  const out = { checked: rows.length, sent: 0, emailed: 0 }
  if (!rows.length) return out
  const hrOff = await companiesWithModuleDisabled([...new Set(rows.map(r => r.company_id))], 'hr')
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()
  for (const [i, p] of rows.entries()) {
    if (outOfTime(deadline, 'delegowania', rows.length - i)) break
    if (hrOff.has(p.company_id)) continue
    const rule = hostRule(p.host_country)
    const a1Applies = A1_APPLIES && isA1Country(p.host_country)
    const declRequired = declarationRequired(rule, p.sector)
    const messages: { title: string; body: string; kind: string; stamp: Record<string, string> }[] = []
    const now = new Date().toISOString()
    const tier = a1Applies ? dueA1Reminder(p, today) : null
    if (tier) {
      messages.push({
        ...REMINDER.a1Expiring(
          { person: p.person_name, country: rule.name, until: a1Deadline(p)!, end: p.end_date },
          tier,
        ),
        kind: `posting_a1_${tier}`,
        stamp: tierStamp(
          tier,
          { month: p.a1_reminder_month_sent_at, two_weeks: p.a1_reminder_2w_sent_at, week: p.a1_reminder_week_sent_at },
          A1_REMINDER_COLS,
          now,
        ),
      })
    }
    const start = dueStartReminder(p, today, { declarationRequired: declRequired, a1Applies })
    if (start) {
      messages.push({
        ...REMINDER.beforeStart({
          person: p.person_name,
          country: rule.name,
          start: p.start_date,
          a1: start.a1,
          declaration: start.declaration ? rule.declaration : null,
        }),
        kind: 'posting_before_start',
        stamp: { start_reminder_sent_at: now },
      })
    }
    for (const m of messages) {
      const link = `/hr/delegowanie?open=${p.id}`
      const { error: insErr } = await supabase.from('client_notifications').insert({
        company_id: p.company_id,
        title: m.title,
        body: m.body,
        type: 'contract_reminder',
        status: 'unread',
        metadata: { kind: m.kind, posting_id: p.id, link },
      })
      if (insErr) {
        console.error('[posting-reminders] insert failed:', insErr.message)
        continue
      }
      await supabase.from('hr_postings').update(m.stamp).eq('id', p.id)
      out.sent++
      if (emailConfigured()) {
        if (!emailCache.has(p.company_id)) emailCache.set(p.company_id, await hrEmails(p.company_id))
        const to = emailCache.get(p.company_id) ?? []
        if (to.length) {
          const res = await sendEmail({
            to,
            subject: m.title,
            text: m.body,
            html: notificationEmailHtml(m.title, m.body, {
              label: REMINDER.button,
              url: withCompany(`${baseUrl}${link}`, p.company_id),
            }),
          })
          if ('error' in res) logMailError('[posting-reminders] email failed:', res.error)
          else out.emailed++
        }
      }
    }
  }
  return out
}
