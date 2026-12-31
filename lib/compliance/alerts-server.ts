import { outOfTime } from '@/lib/cron/partial'
import { chunks, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { sendOrQueueWhatsApp, whatsappConfigured } from '@/lib/whatsapp/send'
import { withCompany } from '@/lib/company-link'
import { todayInPoland } from '@/lib/insurance/reminders'
import { companyAccountants } from '@/lib/si-msk/accountant'
import { addDaysIso } from './engine'
import { ALERT_STATUSES, BEFORE_STEPS, alertDue, whenText, type AlertStep } from './alerts'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Cron dzienny: przypomnienia o terminach obowiązków z company_obligations (30/14/7/3/1/0 dni przed terminem,
 * po terminie 1, 3, 7 dni i dalej co tydzień). Jedno zestawienie na firmę dziennie:
 *  - dzwonek w Panelu klienta i e-mail do Właściciela i Administratora,
 *  - WhatsApp, gdy coś jest pilne (≤ 3 dni albo po terminie),
 *  - po terminie także dzwonek i e-mail do księgowej firmy (eskalacja).
 * Próg zapisuje się w obligation_alerts przed wysyłką (unikalny), więc dwa przebiegi nie wyślą dwa razy.
 */

const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
const plDate = (iso: string) => iso.split('-').reverse().join('.')
export const OBLIGATIONS_LINK = '/zaloz-firme'

interface ObRow {
  id: string
  company_id: string
  rule_code: string
  title: string | null
  due_date: string | null
  status: string
}

interface Person {
  id: string
  name: string | null
  email: string | null
  phone: string | null
}

async function owners(companyId: string): Promise<Person[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, users:user_id (id, name, email, phone)')
    .eq('company_id', companyId)
    .in('role', ['company_owner', 'company_admin'])
  const out = new Map<string, Person>()
  for (const r of (data ?? []) as unknown as { users: Person | null }[]) if (r.users) out.set(r.users.id, r.users)
  return [...out.values()]
}

export function alertLine(o: { title: string | null; rule_code: string; due_date: string | null }, s: AlertStep) {
  return `${o.title || o.rule_code} – termin ${o.due_date ? plDate(o.due_date) : '?'} (${whenText(s.daysLeft)})`
}

export async function runObligationAlerts(deadline: number, today = todayInPoland()) {
  const db = createServiceRoleClient()
  const out = { companies: 0, alerts: 0, emails: 0, whatsapp: 0, escalated: 0 }
  const sentBy = new Map<string, Set<string>>()
  let rows: ObRow[]
  try {
    // Wszystkie strony: obowiązki po terminie zostają na liście, więc ucięta lista nie dochodziła do nowych terminów
    rows = (await fetchAllByKey((after, size) => {
      const q = db
        .from('company_obligations')
        .select('id, company_id, rule_code, title, due_date, status')
        .in('status', [...ALERT_STATUSES])
        .not('due_date', 'is', null)
        .lte('due_date', addDaysIso(today, BEFORE_STEPS[0]))
        .order('id')
        .limit(size)
      return after ? q.gt('id', after) : q
    }, 'id')) as unknown as ObRow[]
    for (const part of chunks(rows.map(r => r.id))) {
      const sent = await fetchAllByKey<{ id: string; obligation_id: string; step: string }>((after, size) => {
        const q = db
          .from('obligation_alerts')
          .select('id, obligation_id, step')
          .in('obligation_id', part)
          .order('id')
          .limit(size)
        return after ? q.gt('id', after) : q
      }, 'id')
      for (const s of sent) sentBy.set(s.obligation_id, (sentBy.get(s.obligation_id) ?? new Set()).add(s.step))
    }
  } catch (e) {
    return { ...out, error: safeErrorText(e) }
  }
  if (!rows.length) return out
  rows.sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))

  const byCompany = new Map<string, { ob: ObRow; step: AlertStep }[]>()
  for (const ob of rows) {
    const step = alertDue(ob, today, sentBy.get(ob.id) ?? new Set())
    if (!step) continue
    const list = byCompany.get(ob.company_id) ?? []
    list.push({ ob, step })
    byCompany.set(ob.company_id, list)
  }
  if (!byCompany.size) return out

  const companyOf = new Map<string, { id: string; name: string | null; is_demo: boolean; deleted_at: string | null }>()
  for (const part of chunks([...byCompany.keys()])) {
    const { data: companies, error } = await db.from('companies').select('id, name, is_demo, deleted_at').in('id', part)
    if (error) return { ...out, error: safeErrorText(error.message) }
    for (const c of companies ?? []) companyOf.set(String(c.id), c)
  }

  for (const [i, [companyId, items]] of [...byCompany].entries()) {
    if (outOfTime(deadline, 'terminy obowiązków (firmy)', byCompany.size - i)) break
    const company = companyOf.get(companyId)
    if (!company || company.deleted_at || company.is_demo) continue

    // Zajmij progi – unikalny (obligation_id, step); co zajął inny przebieg, pomijamy
    const { data: claimed, error: claimErr } = await db
      .from('obligation_alerts')
      .upsert(
        items.map(i => ({
          obligation_id: i.ob.id,
          company_id: companyId,
          step: i.step.key,
          due_date: i.ob.due_date,
          escalated: i.step.escalate,
        })),
        { onConflict: 'obligation_id,step', ignoreDuplicates: true },
      )
      .select('id, obligation_id')
    if (claimErr) {
      console.error('[obligation-alerts] claim:', claimErr.message)
      continue
    }
    const claimedIds = new Set((claimed ?? []).map(c => c.obligation_id as string))
    const mine = items.filter(i => claimedIds.has(i.ob.id))
    if (!mine.length) continue
    out.companies++
    out.alerts += mine.length

    const overdue = mine.filter(i => i.step.overdue)
    const name = String(company.name ?? '')
    const title = overdue.length
      ? `Po terminie: ${overdue.length} ${overdue.length === 1 ? 'obowiązek' : 'obowiązki'} firmy ${name}`
      : `Zbliżają się terminy obowiązków (${mine.length})`
    const lines = mine.map(i => `• ${alertLine(i.ob, i.step)}`)
    const link = OBLIGATIONS_LINK
    const where = 'Деталі, підстава та «Додати підтвердження»: Обов’язки фірми.'
    const body = `${lines.join('\n')}\n\n${where}`
    const url = withCompany(`${baseUrl()}${link}`, companyId)
    const channels: Record<string, number> = { app: 0, email: 0, whatsapp: 0, accountant: 0 }

    const { error: nErr } = await db.from('client_notifications').insert({
      company_id: companyId,
      title,
      body,
      type: 'system',
      status: 'unread',
      metadata: { kind: 'obligation_alert', obligation_ids: mine.map(i => i.ob.id), link },
    })
    if (!nErr) channels.app = 1

    const people = await owners(companyId)
    const emails = [...new Set(people.map(p => p.email).filter((e): e is string => !!e))]
    if (emails.length && emailConfigured()) {
      const r = await sendEmail({
        to: emails,
        subject: title,
        text: body,
        html: notificationEmailHtml(title, body, { label: 'Otwórz obowiązki', url }),
      })
      if (!('error' in r)) {
        channels.email = emails.length
        out.emails += emails.length
      } else logMailError('[obligation-alerts] e-mail:', r.error)
    }

    if (mine.some(i => i.step.urgent) && whatsappConfigured()) {
      const urgent = mine.filter(i => i.step.urgent)
      const text = `MiSK: ${urgent.map(i => alertLine(i.ob, i.step)).join('; ')}. Szczegóły: ${url}`
      const phones = new Map<string, Person>()
      for (const p of people) if (p.phone && !phones.has(p.phone)) phones.set(p.phone, p)
      for (const [phone, p] of phones) {
        const r = await sendOrQueueWhatsApp({
          to: phone,
          body: text,
          companyId,
          companyName: name,
          userName: p.name,
          action: 'obligation_alert',
        }).catch(e => ({ ok: false as const, error: (e as Error).message, queued: false }))
        if (r.ok) {
          channels.whatsapp++
          out.whatsapp++
        }
      }
    }

    // Eskalacja: po terminie także do księgowej firmy
    if (overdue.length) {
      const accountants = await companyAccountants(db, companyId)
      if (accountants.length) {
        const aBody = `Firma ${name} ma obowiązki po terminie:\n${overdue.map(i => `• ${alertLine(i.ob, i.step)}`).join('\n')}\n\nSprawdź z klientem, co zostało zrobione, i dodaj dowód albo oznacz „Nie dotyczy”.`
        await db.from('client_notifications').insert(
          accountants.map(a => ({
            company_id: companyId,
            user_id: a.id,
            assigned_to: a.id,
            title: `Klient po terminie: ${name}`,
            body: aBody,
            type: 'system',
            status: 'unread',
            metadata: {
              kind: 'obligation_escalation',
              obligation_ids: overdue.map(i => i.ob.id),
              link,
            },
          })),
        )
        const to = [...new Set(accountants.map(a => a.email).filter((e): e is string => !!e))]
        if (to.length && emailConfigured()) {
          const r = await sendEmail({
            to,
            subject: `Klient po terminie: ${name}`,
            text: aBody,
            html: notificationEmailHtml(`Klient po terminie: ${name}`, aBody, {
              label: 'Otwórz firmę klienta',
              url: withCompany(`${baseUrl()}/client`, companyId),
            }),
          })
          if ('error' in r) logMailError('[obligation-alerts] e-mail księgowej:', r.error)
        }
        channels.accountant = accountants.length
        out.escalated++
      }
    }

    await db
      .from('obligation_alerts')
      .update({ channels })
      .in(
        'id',
        (claimed ?? []).map(c => c.id as string),
      )
  }
  return out
}
