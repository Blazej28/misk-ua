import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'
import { withCompany } from '@/lib/company-link'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { todayInPoland } from '@/lib/insurance/reminders'
import { sendPushToUser } from '@/lib/push/send'
import { effectivePermissions } from '@/lib/team'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import {
  STATEMENT_NOTICE_KIND,
  emailToday,
  monthToRemind,
  remindsFor,
  statementReminder,
  statementsLink,
  type StatementAccount,
} from './statement-files-core'

/** Wyciągi z banku dla księgowej: pliki, przypomnienia klienta (codzienne i przyciskiem „Przypomnij”). */

export const ACCOUNT_COLS =
  'id, company_id, name, bank_name, account_number, status, accountant_access, statement_reminder, created_at'
export type CompanyStatementAccount = StatementAccount & { company_id: string }

/** Kto po stronie klienta dostaje przypomnienie: osoby z uprawnieniem do banku, bez księgowych i podglądu. */
async function recipients(companyId: string): Promise<{ id: string; email: string | null }[]> {
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id, role, permissions, notification_email, users:user_id (email, is_demo)')
    .eq('company_id', companyId)
  if (error) throw new Error(error.message)
  const out = new Map<string, { id: string; email: string | null }>()
  for (const r of (data ?? []) as unknown as {
    user_id: string
    role: string
    permissions: string[] | null
    notification_email: string | null
    users: { email: string | null; is_demo: boolean | null } | null
  }[]) {
    if (isCompanyAccountantRole(r.role) || r.role === 'viewer') continue
    if (!effectivePermissions(r.role, r.permissions).includes('bank')) continue
    out.set(r.user_id, {
      id: r.user_id,
      email: r.users?.is_demo ? null : r.notification_email || r.users?.email || null,
    })
  }
  return [...out.values()]
}

/** Zamyka nieprzeczytane przypomnienia o wyciągach (nowe je zastępuje albo wszystko już wgrane). */
export async function closeStatementNotices(companyId: string) {
  await createServiceRoleClient()
    .from('client_notifications')
    .update({ status: 'resolved' })
    .eq('company_id', companyId)
    .eq('status', 'unread')
    .eq('metadata->>kind', STATEMENT_NOTICE_KIND)
}

export type RemindResult = { sent: number; reason?: 'no_recipients' | 'already_today' }

/** Jedno przypomnienie firmy o brakujących wyciągach. Każdy rachunek najwyżej raz dziennie (osobno automat i przycisk). */
export async function remindCompany(opts: {
  companyId: string
  companyName: string | null
  accounts: StatementAccount[]
  month: string
  today: string
  source: 'auto' | 'manual'
  actorId?: string | null
  email: boolean
}): Promise<RemindResult> {
  const { companyId, month, today, source } = opts
  const people = await recipients(companyId)
  if (!people.length) return { sent: 0, reason: 'no_recipients' }
  const db = createServiceRoleClient()
  // Najpierw zapis „wysłane dziś”: drugi przebieg crona albo drugie kliknięcie nie wyśle tego samego ponownie
  const { data: claimed, error } = await db
    .from('bank_statement_reminders')
    .upsert(
      opts.accounts.map(a => ({
        company_id: companyId,
        bank_account_id: a.id,
        month,
        sent_on: today,
        source,
        created_by: opts.actorId ?? null,
      })),
      { onConflict: 'bank_account_id,month,sent_on,source', ignoreDuplicates: true },
    )
    .select('bank_account_id')
  if (error) throw new Error(error.message)
  const fresh = new Set((claimed ?? []).map(c => c.bank_account_id as string))
  const accounts = opts.accounts.filter(a => fresh.has(a.id))
  if (!accounts.length) return { sent: 0, reason: 'already_today' }

  const msg = statementReminder(accounts, month, today, source === 'manual')
  const link = statementsLink(month)
  if (source === 'auto') await closeStatementNotices(companyId)
  const { error: insErr } = await db.from('client_notifications').insert(
    people.map(p => ({
      company_id: companyId,
      title: msg.title,
      body: msg.body,
      type: 'reminder',
      status: 'unread',
      assigned_to: p.id,
      metadata: { kind: STATEMENT_NOTICE_KIND, month, link },
    })),
  )
  if (insErr) throw new Error(insErr.message)
  await Promise.all(
    people.map(p =>
      sendPushToUser(p.id, {
        title: msg.title,
        body: msg.body.slice(0, 200),
        url: link,
        companyId,
        tag: `bank-statements-${companyId}`,
        direct: source === 'manual',
      }).catch(() => 0),
    ),
  )
  const to = [...new Set(people.map(p => p.email).filter((e): e is string => !!e))]
  if (opts.email && to.length && emailConfigured()) {
    const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
    const text = opts.companyName ? `${opts.companyName}\n\n${msg.body}` : msg.body
    const r = await sendEmail({
      to,
      subject: msg.title,
      text,
      html: notificationEmailHtml(msg.title, text, {
        label: 'Завантажити виписку',
        url: withCompany(`${base}${link}`, companyId),
      }),
    })
    if ('error' in r) logMailError('[wyciagi-przypomnienia] e-mail:', r.error)
  }
  return { sent: people.length }
}

/** Rachunki, które mają już wyciąg za miesiąc (dokument nadal w tej firmie). */
export async function accountsWithStatement(month: string, companyId?: string): Promise<Set<string>> {
  const db = createServiceRoleClient()
  const rows = await fetchAll<{ bank_account_id: string; company_id: string; documents: { company_id: string } }>(
    (from, to) => {
      let q = db
        .from('bank_statement_files')
        .select('id, bank_account_id, company_id, documents!inner(company_id)')
        .eq('month', month)
      if (companyId) q = q.eq('company_id', companyId)
      return q.order('id').range(from, to) as never
    },
  )
  return new Set(rows.filter(r => r.documents.company_id === r.company_id).map(r => r.bank_account_id))
}

/**
 * Codzienny przebieg (/api/cron/wyciagi-przypomnienia): firmy z księgową w MiSK, którym brakuje wyciągu
 * za poprzedni miesiąc z któregoś rachunku. Bez firm demo i usuniętych.
 */
export async function runStatementReminders(deadline: number, today = todayInPoland()) {
  const month = monthToRemind(today)
  const out = { month, companies: 0, reminded: 0, failed: 0, left: 0 }
  if (!month) return out
  const db = createServiceRoleClient()
  const members = await fetchAll<{ company_id: string; companies: { name: string | null } }>(
    (from, to) =>
      db
        .from('company_users')
        .select('id, company_id, companies!inner(name, deleted_at, is_demo)')
        .in('role', ['accountant', 'accountant_admin'])
        .is('companies.deleted_at', null)
        .eq('companies.is_demo', false)
        .order('id')
        .range(from, to) as never,
  )
  const names = new Map(members.map(m => [m.company_id, m.companies.name]))
  if (!names.size) return out
  const have = await accountsWithStatement(month)
  const missing = new Map<string, StatementAccount[]>()
  for (const ids of chunks([...names.keys()].sort(), 150)) {
    const accounts = await fetchAll<CompanyStatementAccount>(
      (from, to) =>
        db
          .from('company_bank_accounts')
          .select(ACCOUNT_COLS)
          .in('company_id', ids)
          .order('id')
          .range(from, to) as never,
    )
    for (const a of accounts)
      if (!have.has(a.id) && remindsFor(a, month)) missing.set(a.company_id, [...(missing.get(a.company_id) ?? []), a])
  }
  out.companies = missing.size
  let done = 0
  for (const [companyId, accounts] of missing) {
    if (Date.now() > deadline) break
    done++
    try {
      const r = await remindCompany({
        companyId,
        companyName: names.get(companyId) ?? null,
        accounts,
        month,
        today,
        source: 'auto',
        email: emailToday(today),
      })
      if (r.sent) out.reminded++
    } catch (e) {
      // Błąd jednej firmy nie zatrzymuje pozostałych
      out.failed++
      console.error('[wyciagi-przypomnienia]', companyId, (e as Error).message)
    }
  }
  out.left = missing.size - done
  return out
}
