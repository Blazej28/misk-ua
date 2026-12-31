import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds } from '@/lib/auth/company-access'
import { addMessage } from '@/lib/messages/service'
import { sendEmailBatch, type EmailMessage } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { appBaseUrl } from '@/lib/email/signature'
import type { SessionUser } from '@/lib/session'
import { officeRows, officeView } from './office-rows'
import {
  BROADCAST_ROLES,
  DUPLICATE_WINDOW_DAYS,
  fillVars,
  pickRecipients,
  subjectKey,
  type BroadcastClient,
  type BroadcastInput,
} from './broadcast-core'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Komunikaty biura do wielu klientów: dla każdej zaznaczonej firmy osobna rozmowa w Wiadomościach
 * (księgowa + wybrane osoby klienta), push jak przy zwykłej wiadomości i – na życzenie – e-mail.
 * Klient odpowiada w swojej rozmowie, więc odpowiedź trafia tylko do księgowej (jak sprawa klienta).
 */

type Db = ReturnType<typeof createServiceRoleClient>

/** Firmy, do których księgowa może wysyłać komunikaty (scope = null u superadmina: tylko firmy, w których jest księgową). */
export async function broadcastCompanyIds(user: SessionUser, scope: string[] | null): Promise<string[]> {
  return scope ?? (await accountantCompanyIds(user.id))
}

interface MemberRow {
  company_id: string
  user_id: string
  role: string
  notification_email: string | null
  users: { email: string | null; name: string | null; is_demo?: boolean | null } | null
}

async function membersOf(db: Db, ids: string[]): Promise<MemberRow[]> {
  const out: MemberRow[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await allRows(
      db
        .from('company_users')
        .select('company_id, user_id, role, notification_email, users:user_id (email, name, is_demo)')
        .in('company_id', ids.slice(i, i + 200)),
    )
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as unknown as MemberRow[]))
  }
  return out
}

const isStaffRole = (r: string) => r === 'accountant' || r === 'accountant_admin'

export interface ClientListItem extends BroadcastClient {
  /** liczba osób w firmie wg roli (bez księgowych) */
  people: Record<string, number>
}

/** Lista klientów do wyboru z liczbą osób w każdej roli. */
export async function loadBroadcastClients(ids: string[], userId: string): Promise<ClientListItem[]> {
  if (!ids.length) return []
  const db = createServiceRoleClient()
  const companies: BroadcastClient[] = []
  const settings = new Map<string, string | null>()
  const view = await officeView(userId, ids)
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200)
    const [{ data, error }, { data: s, error: sError }] = await Promise.all([
      db
        .from('companies')
        .select('id, name, nip, legal_form, tax_form, vat_payer')
        .in('id', part)
        .is('deleted_at', null),
      db
        .from('office_client_settings')
        .select('company_id, accountant_user_id, office_key, updated_by, updated_at')
        .in('company_id', part),
    ])
    if (error ?? sError) throw new Error((error ?? sError)!.message)
    for (const c of (data ?? []) as Omit<BroadcastClient, 'accountant_user_id'>[])
      companies.push({ ...c, accountant_user_id: null })
    // Klient dwóch biur: opiekun z tego biura
    for (const r of await officeRows(view, s, x => String(x.company_id)))
      settings.set(r.company_id, r.accountant_user_id)
  }
  const members = await membersOf(
    db,
    companies.map(c => c.id),
  )
  const staffByCompany = new Map<string, Set<string>>()
  for (const m of members)
    if (isStaffRole(m.role)) {
      const s = staffByCompany.get(m.company_id) ?? new Set<string>()
      s.add(m.user_id)
      staffByCompany.set(m.company_id, s)
    }
  return companies
    .map(c => {
      const people: Record<string, number> = {}
      const staff = staffByCompany.get(c.id) ?? new Set<string>()
      for (const m of members) {
        if (m.company_id !== c.id || isStaffRole(m.role) || staff.has(m.user_id)) continue
        if (!(BROADCAST_ROLES as readonly string[]).includes(m.role)) continue
        people[m.role] = (people[m.role] ?? 0) + 1
      }
      return { ...c, accountant_user_id: settings.get(c.id) ?? null, people }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

export interface CompanyPlan {
  company: BroadcastClient
  recipients: { user_id: string; email: string | null; name: string }[]
  duplicate: boolean
}

/** Kto dostanie komunikat w każdej firmie i które firmy dostały już ten temat w ostatnich 7 dniach. */
export async function planBroadcast(
  sender: SessionUser,
  input: Pick<BroadcastInput, 'subject' | 'companyIds' | 'roles'>,
): Promise<CompanyPlan[]> {
  const db = createServiceRoleClient()
  const clients = await loadBroadcastClients(input.companyIds, sender.id)
  const members = await membersOf(
    db,
    clients.map(c => c.id),
  )
  const since = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 86_400_000).toISOString()
  const key = subjectKey(input.subject)
  const dup = new Set<string>()
  for (let i = 0; i < clients.length; i += 200) {
    const { data } = await db
      .from('office_broadcast_targets')
      .select('company_id')
      .in(
        'company_id',
        clients.slice(i, i + 200).map(c => c.id),
      )
      .eq('subject_key', key)
      .eq('status', 'sent')
      .gte('created_at', since)
    for (const r of (data ?? []) as { company_id: string }[]) dup.add(r.company_id)
  }
  return clients.map(c => {
    const own = members.filter(m => m.company_id === c.id)
    const staff = new Set(own.filter(m => isStaffRole(m.role)).map(m => m.user_id))
    const picked = pickRecipients(own, input.roles, sender.id, staff)
    return {
      company: c,
      duplicate: dup.has(c.id),
      recipients: picked.map(m => ({
        user_id: m.user_id,
        // konto demo nie dostaje e-maili (lib/demo/guard.ts)
        email: m.users?.is_demo ? null : m.notification_email || m.users?.email || null,
        name: m.users?.name || m.users?.email || '',
      })),
    }
  })
}

export interface BroadcastResult {
  broadcastId: string | null
  sent: number
  recipients: number
  emails: number
  skippedDuplicate: string[]
  noRecipients: string[]
  failed: string[]
  emailErrors: string[]
}

async function inChunks<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

export async function sendBroadcast(
  sender: SessionUser,
  input: BroadcastInput,
  files: File[],
): Promise<BroadcastResult> {
  const db = createServiceRoleClient()
  const plans = await planBroadcast(sender, input)
  const key = subjectKey(input.subject)
  const { data: b, error } = await db
    .from('office_broadcasts')
    .insert({
      sender_user_id: sender.id,
      subject: input.subject,
      subject_key: key,
      body: input.body,
      roles: input.roles,
      send_email: input.sendEmail,
      attachment_count: files.length,
    })
    .select('id')
    .single()
  if (error || !b) throw new Error(error?.message ?? 'Nie udało się zapisać komunikatu')
  const broadcastId = b.id as string

  const res: BroadcastResult = {
    broadcastId,
    sent: 0,
    recipients: 0,
    emails: 0,
    skippedDuplicate: [],
    noRecipients: [],
    failed: [],
    emailErrors: [],
  }
  const targets: Record<string, unknown>[] = []
  const emails: Omit<EmailMessage, 'attachments' | 'authCode'>[] = []
  /** ten sam tekst do tej samej osoby (np. właściciel kilku firm) – jeden e-mail i jeden push */
  const emailed = new Set<string>()
  const pushed = new Set<string>()
  const base = appBaseUrl()

  await inChunks(plans, 6, async p => {
    const c = p.company
    const target = { broadcast_id: broadcastId, company_id: c.id, subject_key: key }
    if (p.duplicate) {
      res.skippedDuplicate.push(c.name)
      targets.push({ ...target, status: 'skipped_duplicate' })
      return
    }
    if (!p.recipients.length) {
      res.noRecipients.push(c.name)
      targets.push({ ...target, status: 'no_recipients' })
      return
    }
    const subject = fillVars(input.subject, c)
    const body = fillVars(input.body, c)
    const { data: thread, error: tErr } = await db
      .from('message_threads')
      .insert({ company_id: c.id, subject, created_by: sender.id })
      .select('id')
      .single()
    if (tErr || !thread) {
      res.failed.push(c.name)
      targets.push({ ...target, status: 'failed', error: tErr?.message?.slice(0, 300) ?? null })
      return
    }
    const threadId = thread.id as string
    const { error: mErr } = await db
      .from('message_thread_members')
      .insert([sender.id, ...p.recipients.map(r => r.user_id)].map(user_id => ({ thread_id: threadId, user_id })))
    const textKey = `${subject}\n${body}`
    const pushKeys = p.recipients.map(r => `${r.user_id}\n${textKey}`)
    const skipPush = pushKeys.every(k => pushed.has(k))
    pushKeys.forEach(k => pushed.add(k))
    const msg = mErr
      ? { error: mErr.message }
      : await addMessage({
          companyId: c.id,
          threadId,
          senderId: sender.id,
          body,
          files,
          needsSignature: false,
          authorKind: 'accountant',
          skipPush,
        })
    if ('error' in msg) {
      await db.from('message_threads').delete().eq('id', threadId)
      res.failed.push(c.name)
      targets.push({ ...target, status: 'failed', error: String(msg.error).slice(0, 300) })
      return
    }
    let emailCount = 0
    if (input.sendEmail) {
      const link = `${base}/messages?rozmowa=${encodeURIComponent(threadId)}`
      const att = files.length ? `\n\nZałączniki (${files.length}) są w aplikacji MiSK w Wiadomościach.` : ''
      const footer = `\n\n—\n${sender.name || sender.email} · komunikat od Twojego biura rachunkowego wysłany przez MiSK do ${c.name}. Możesz odpisać na ten e-mail albo w aplikacji.`
      for (const r of p.recipients) {
        if (!r.email) continue
        const ek = `${r.email.toLowerCase()}\n${textKey}`
        if (emailed.has(ek)) continue
        emailed.add(ek)
        emailCount++
        emails.push({
          to: [r.email],
          replyTo: sender.email || null,
          subject,
          html: notificationEmailHtml(subject, body + att + footer, { label: 'Otwórz w MiSK', url: link }),
          text: `${body}${att}${footer}\n\n${link}`,
        })
      }
    }
    res.sent++
    res.recipients += p.recipients.length
    targets.push({
      ...target,
      status: 'sent',
      thread_id: threadId,
      recipient_count: p.recipients.length,
      email_count: emailCount,
    })
  })

  if (emails.length) {
    const r = await sendEmailBatch(emails)
    res.emails = r.sent
    res.emailErrors = r.errors
  }
  for (let i = 0; i < targets.length; i += 500)
    await db.from('office_broadcast_targets').insert(targets.slice(i, i + 500))
  const status = res.failed.length || res.emailErrors.length ? (res.sent ? 'partial' : 'failed') : 'sent'
  await db
    .from('office_broadcasts')
    .update({
      company_count: res.sent,
      recipient_count: res.recipients,
      email_count: res.emails,
      skipped_count: res.skippedDuplicate.length + res.noRecipients.length,
      status: res.sent || !res.failed.length ? status : 'failed',
      finished_at: new Date().toISOString(),
    })
    .eq('id', broadcastId)
  return res
}

/** Ostatnie komunikaty osoby (historia na ekranie) z listą firm. */
export async function broadcastHistory(userId: string, limit = 20) {
  const db = createServiceRoleClient()
  const { data } = await db
    .from('office_broadcasts')
    .select(
      'id, subject, body, roles, send_email, company_count, recipient_count, email_count, skipped_count, attachment_count, status, created_at',
    )
    .eq('sender_user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit)
  const list = (data ?? []) as { id: string }[]
  if (!list.length) return []
  const { data: t } = await allRows(
    db
      .from('office_broadcast_targets')
      .select('broadcast_id, company_id, status, thread_id, companies:company_id (name)')
      .in(
        'broadcast_id',
        list.map(b => b.id),
      ),
  )
  const rows = (t ?? []) as unknown as {
    broadcast_id: string
    company_id: string
    status: string
    thread_id: string | null
    companies: { name: string } | null
  }[]
  // odpowiedzi klientów: wiadomości w rozmowach komunikatu od kogoś innego niż nadawca
  const threadIds = rows.map(r => r.thread_id).filter((x): x is string => !!x)
  const replied = new Set<string>()
  for (let i = 0; i < threadIds.length; i += 300) {
    const { data: m } = await allRows(
      db
        .from('messages')
        .select('thread_id')
        .in('thread_id', threadIds.slice(i, i + 300))
        .neq('sender_id', userId)
        .not('sender_id', 'is', null),
    )
    for (const r of (m ?? []) as { thread_id: string }[]) replied.add(r.thread_id)
  }
  return list.map(b => ({
    ...b,
    targets: rows
      .filter(r => r.broadcast_id === b.id)
      .map(r => ({
        company_id: r.company_id,
        name: r.companies?.name ?? '',
        status: r.status,
        thread_id: r.thread_id,
        replied: !!r.thread_id && replied.has(r.thread_id),
      })),
  }))
}

/** Daty ostatnich wysyłek osoby (przerwa i dzienny limit). */
export async function recentBroadcastTimes(userId: string): Promise<string[]> {
  const { data } = await createServiceRoleClient()
    .from('office_broadcasts')
    .select('created_at')
    .eq('sender_user_id', userId)
    .gte('created_at', new Date(Date.now() - 24 * 3600_000).toISOString())
    .limit(100)
  return ((data ?? []) as { created_at: string }[]).map(r => r.created_at)
}
