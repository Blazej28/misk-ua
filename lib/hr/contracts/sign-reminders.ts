import { outOfTime } from '@/lib/cron/partial'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { effectivePermissions } from '@/lib/team'
import { withCompany } from '@/lib/company-link'
import { sendOrQueueWhatsApp, whatsappConfigured } from '@/lib/whatsapp/send'
import { SR } from '@/lib/hr/contracts/register-texts'
import {
  MANUAL_REMINDER_GAP_MS,
  SIGN_REMINDER_EVERY_DAYS,
  dueSignatureReminder,
  isSignPending,
  manualReminderAllowed,
  nextSignReminderAt,
  signatureReminderMessage,
} from '@/lib/hr/contracts/sign'
import { todayInCountry } from '@/lib/today'

/**
 * Przypomnienia o brakujących podpisanych umowach (Kadry → Umowy):
 *  - automatycznie z codziennego crona: pierwsze po 7 dniach od przygotowania umowy, potem co 7 dni,
 *  - ręcznie: „Przypomnij teraz” (najwyżej raz na 10 minut na umowę),
 *  - kanały: dzwonek w aplikacji, e-mail i WhatsApp do osób z uprawnieniem „Kadry i płace” (właściciel też je ma),
 *  - koniec: skan podpisanej umowy (stan „scanned”) albo „Nie pilnuj podpisu” (stan null),
 *  - bez dubli: znacznik contract_sign_reminder_sent_at zajmowany warunkowym UPDATE (dwa crony naraz nie wyślą
 *    dwa razy), a historia (hr_contract_sign_reminders) ma unikalny wpis automatyczny na osobę i dzień.
 */

type Db = ReturnType<typeof createServiceRoleClient>
export type ReminderKind = 'auto' | 'manual' | 'cancelled' | 'done'

export interface PendingWorker {
  id: string
  company_id: string
  first_name: string
  last_name: string
  contract_sign_status: string | null
  contract_sign_since: string | null
  contract_sign_reminder_sent_at: string | null
}

const WORKER_COLS =
  'id, company_id, first_name, last_name, contract_sign_status, contract_sign_since, contract_sign_reminder_sent_at'
const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
export const SIGN_LINK = '/hr/contracts?sign=pending'

interface Recipient {
  userId: string
  name: string | null
  email: string | null
  phone: string | null
}

/** Właściciel i osoby z uprawnieniem „Kadry i płace” w tej firmie. */
export async function signRecipients(db: Db, companyId: string): Promise<Recipient[]> {
  const { data } = await db
    .from('company_users')
    .select('user_id, role, permissions, users:user_id (id, name, email, phone)')
    .eq('company_id', companyId)
  const out = new Map<string, Recipient>()
  for (const r of (data ?? []) as unknown as {
    user_id: string
    role: string
    permissions: string[] | null
    users: { id: string; name: string | null; email: string | null; phone: string | null } | null
  }[]) {
    if (!r.users || !effectivePermissions(r.role, r.permissions).includes('hr')) continue
    out.set(r.users.id, { userId: r.users.id, name: r.users.name, email: r.users.email, phone: r.users.phone })
  }
  return [...out.values()]
}

/**
 * Zajmuje znacznik przypomnienia warunkowym UPDATE – tylko te osoby, których nikt w międzyczasie nie przypomniał.
 * auto: ostatnie przypomnienie starsze niż 7 dni (z godziną luzu); manual: starsze niż 10 minut.
 */
export async function claimReminder(
  db: Db,
  ids: string[],
  kind: 'auto' | 'manual',
  now = Date.now(),
): Promise<string[]> {
  if (!ids.length) return []
  const gap = kind === 'auto' ? SIGN_REMINDER_EVERY_DAYS * 86_400_000 - 3_600_000 : MANUAL_REMINDER_GAP_MS
  const threshold = new Date(now - gap).toISOString()
  const { data, error } = await db
    .from('attendance_workers')
    .update({ contract_sign_reminder_sent_at: new Date(now).toISOString() })
    .in('id', ids)
    .in('contract_sign_status', ['to_sign', 'signed'])
    .or(`contract_sign_reminder_sent_at.is.null,contract_sign_reminder_sent_at.lt.${threshold}`)
    .select('id')
  if (error) throw new Error(error.message)
  return (data ?? []).map(r => r.id as string)
}

/** Wysyła jedno przypomnienie dla firmy o podanych osobach i zapisuje historię. */
export async function sendSignReminder(
  db: Db,
  opts: { companyId: string; workers: PendingWorker[]; kind: 'auto' | 'manual'; userId?: string | null; now?: number },
): Promise<{ workers: number; bell: boolean; email: number; whatsapp: number; queued: number }> {
  const now = opts.now ?? Date.now()
  const empty = { workers: 0, bell: false, email: 0, whatsapp: 0, queued: 0 }
  const claimed = new Set(
    await claimReminder(
      db,
      opts.workers.map(w => w.id),
      opts.kind,
      now,
    ),
  )
  const people = opts.workers.filter(w => claimed.has(w.id))
  if (!people.length) return empty
  const { data: company } = await db.from('companies').select('name').eq('id', opts.companyId).maybeSingle()
  const companyName = (company?.name as string) || ''
  const msg = signatureReminderMessage(people, companyName)
  const out = { ...empty, workers: people.length }

  const { error: insErr } = await db.from('client_notifications').insert({
    company_id: opts.companyId,
    title: msg.title,
    body: msg.body,
    type: 'contract_reminder',
    status: 'unread',
    metadata: { kind: 'signature', worker_ids: people.map(p => p.id), link: SIGN_LINK, reminder: opts.kind },
  })
  if (insErr) console.error('[sign-reminders] dzwonek:', insErr.message)
  else out.bell = true

  const recipients = await signRecipients(db, opts.companyId)
  const emails = [...new Set(recipients.map(r => r.email).filter((e): e is string => !!e))]
  if (emails.length && emailConfigured()) {
    const res = await sendEmail({
      to: emails,
      subject: msg.title,
      text: msg.body,
      html: notificationEmailHtml(msg.title, msg.body, {
        label: SR.emailButton,
        url: withCompany(`${baseUrl()}${SIGN_LINK}`, opts.companyId),
      }),
    })
    if ('error' in res) logMailError('[sign-reminders] e-mail:', res.error)
    else out.email = emails.length
  }

  if (whatsappConfigured()) {
    const phones = new Map<string, Recipient>()
    for (const r of recipients) if (r.phone && !phones.has(r.phone)) phones.set(r.phone, r)
    for (const [phone, r] of phones) {
      const res = await sendOrQueueWhatsApp({
        to: phone,
        body: msg.whatsapp,
        companyId: opts.companyId,
        companyName,
        userName: r.name,
        action: 'hr_sign_reminder',
      }).catch(e => ({
        ok: false as const,
        error: (e as Error).message,
        queued: false,
      }))
      if (res.ok && !res.queued) out.whatsapp++
      else if (res.queued) out.queued++
      else if (!res.ok) console.error('[sign-reminders] WhatsApp:', res.error)
    }
  }

  const sentOn = todayInCountry(new Date(now))
  const channels = { bell: out.bell, email: out.email, whatsapp: out.whatsapp, queued: out.queued }
  const { error: histErr } = await db.from('hr_contract_sign_reminders').insert(
    people.map(p => ({
      company_id: opts.companyId,
      worker_id: p.id,
      kind: opts.kind,
      sign_status: p.contract_sign_status,
      sent_at: new Date(now).toISOString(),
      sent_on: sentOn,
      sent_by: opts.userId ?? null,
      channels,
      recipients: recipients.map(r => r.name || r.email || r.phone || '').filter(Boolean),
      message: msg.whatsapp,
    })),
  )
  if (histErr) console.error('[sign-reminders] historia:', histErr.message)
  return out
}

/** Codzienny cron: przypomnienia, którym minęło 7 dni (jedno powiadomienie na firmę). */
export async function runSignReminders(deadline?: number, now = Date.now(), skipCompanies: Set<string> = new Set()) {
  const db = createServiceRoleClient()
  const data = (await fetchAllByKey((after, size) => {
    const q = db
      .from('attendance_workers')
      .select(WORKER_COLS)
      .eq('active', true)
      .in('contract_sign_status', ['to_sign', 'signed'])
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')) as unknown as PendingWorker[]
  const due = data.filter(w => !skipCompanies.has(w.company_id) && dueSignatureReminder(w, now))
  const byCompany = new Map<string, PendingWorker[]>()
  for (const w of due) byCompany.set(w.company_id, [...(byCompany.get(w.company_id) ?? []), w])
  const out = { checked: data.length, due: due.length, sent: 0, emailed: 0, whatsapp: 0 }
  for (const [i, [companyId, workers]] of [...byCompany].entries()) {
    if (outOfTime(deadline, 'umowy do podpisu (firmy)', byCompany.size - i)) break
    const r = await sendSignReminder(db, { companyId, workers, kind: 'auto', now })
    if (r.workers) out.sent++
    if (r.email) out.emailed++
    out.whatsapp += r.whatsapp + r.queued
  }
  return out
}

/** „Przypomnij teraz”: wybrane osoby (albo wszystkie czekające) w firmie. */
export async function remindNow(companyId: string, workerIds: string[] | null, userId: string, now = Date.now()) {
  const db = createServiceRoleClient()
  let q = db
    .from('attendance_workers')
    .select(WORKER_COLS)
    .eq('company_id', companyId)
    .eq('active', true)
    .in('contract_sign_status', ['to_sign', 'signed'])
  if (workerIds?.length) q = q.in('id', workerIds)
  const { data, error } = await q.limit(500)
  if (error) throw new Error(error.message)
  const all = (data ?? []) as PendingWorker[]
  const allowed = all.filter(w => manualReminderAllowed(w, now))
  if (!allowed.length) return { workers: 0, tooSoon: all.length > 0, bell: false, email: 0, whatsapp: 0, queued: 0 }
  const r = await sendSignReminder(db, { companyId, workers: allowed, kind: 'manual', userId, now })
  return { ...r, tooSoon: r.workers === 0 && all.length > 0 }
}

/** Wpis w historii bez wysyłki: wyłączenie pilnowania podpisu albo wgrany skan (koniec przypomnień). */
export async function logSignEvent(
  db: Db,
  e: {
    companyId: string
    workerId: string
    kind: 'cancelled' | 'done'
    userId?: string | null
    prevStatus?: string | null
  },
) {
  const now = new Date()
  const { error } = await db.from('hr_contract_sign_reminders').insert({
    company_id: e.companyId,
    worker_id: e.workerId,
    kind: e.kind,
    sign_status: e.prevStatus ?? null,
    sent_at: now.toISOString(),
    sent_on: todayInCountry(now),
    sent_by: e.userId ?? null,
    channels: {},
    recipients: [],
    message: null,
  })
  if (error) console.error('[sign-reminders] historia:', error.message)
}

/** Panel: liczba brakujących umów, ostatnie i następne przypomnienie, lista osób i historia. */
export async function signReminderOverview(companyId: string, now = Date.now()) {
  const db = createServiceRoleClient()
  const [{ data: workers }, hist] = await Promise.all([
    db
      .from('attendance_workers')
      .select(WORKER_COLS)
      .eq('company_id', companyId)
      .eq('active', true)
      .in('contract_sign_status', ['to_sign', 'signed'])
      .order('last_name')
      .limit(500),
    db
      .from('hr_contract_sign_reminders')
      .select(
        'id, worker_id, kind, sign_status, sent_at, sent_by, channels, recipients, worker:attendance_workers(first_name, last_name)',
      )
      .eq('company_id', companyId)
      .order('sent_at', { ascending: false })
      .limit(200),
  ])
  const raw = hist.error ? [] : (hist.data ?? [])
  const userIds = [...new Set(raw.map(h => h.sent_by as string | null).filter((x): x is string => !!x))]
  const { data: users } = userIds.length
    ? await db.from('users').select('id, name, email').in('id', userIds)
    : { data: [] }
  const userName = new Map(
    (users ?? []).map(u => [u.id as string, ((u.name as string) || (u.email as string) || '') as string]),
  )
  const history = raw.map(h => ({ ...h, sent_by_name: h.sent_by ? (userName.get(h.sent_by as string) ?? null) : null }))
  const pending = ((workers ?? []) as PendingWorker[]).filter(w => isSignPending(w.contract_sign_status))
  const rows = pending.map(w => {
    const mine = history.filter(
      h =>
        h.worker_id === w.id &&
        (h.kind === 'auto' || h.kind === 'manual') &&
        (!w.contract_sign_since || (h.sent_at as string) >= w.contract_sign_since),
    )
    return {
      id: w.id,
      name: `${w.first_name} ${w.last_name}`,
      status: w.contract_sign_status,
      since: w.contract_sign_since,
      last: w.contract_sign_reminder_sent_at,
      next: nextSignReminderAt(w, now),
      count: mine.length,
      canRemind: manualReminderAllowed(w, now),
    }
  })
  const lasts = rows
    .map(r => r.last)
    .filter((x): x is string => !!x)
    .sort()
  const nexts = rows
    .map(r => r.next)
    .filter((x): x is string => !!x)
    .sort()
  return {
    count: rows.length,
    last: lasts.length ? lasts[lasts.length - 1] : null,
    next: nexts.length ? nexts[0] : null,
    everyDays: SIGN_REMINDER_EVERY_DAYS,
    workers: rows,
    history,
    missingTable: !!hist.error,
  }
}

/** Czy do tej firmy wyszło niedawno przypomnienie o podpisie (zdjęcie bez opisu na WhatsAppie = pewnie odpowiedź). */
export async function recentSignReminder(companyId: string, days = 14): Promise<boolean> {
  const db = createServiceRoleClient()
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data, error } = await db
    .from('hr_contract_sign_reminders')
    .select('id')
    .eq('company_id', companyId)
    .in('kind', ['auto', 'manual'])
    .gte('sent_at', since)
    .limit(1)
  if (error || !data?.length) return false
  const { data: pend } = await db
    .from('attendance_workers')
    .select('id')
    .eq('company_id', companyId)
    .eq('active', true)
    .in('contract_sign_status', ['to_sign', 'signed'])
    .limit(1)
  return !!pend?.length
}
