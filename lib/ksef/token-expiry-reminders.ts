import { readChecked, readLogged } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { effectivePermissions } from '@/lib/team'
import { todayInPoland } from './token-expiry-core'
import { withCompany } from '@/lib/company-link'
import { openSecret } from '@/lib/ksef/credentials'
import { DAY_MS, KSEF_TOKEN_REMINDER_TYPE, daysUntil, dueTokenReminder, tokenReminderText } from './token-expiry-core'

/**
 * Przypomnienia o wygasającym tokenie KSeF (codzienny cron /api/cron/daily).
 * Data „Ważny do” (ksef_credentials.valid_until) pochodzi z KSeF. Przypominamy:
 * - 14 dni przed, 3 dni przed i raz po wygaśnięciu (do 7 dni po), każde przypomnienie raz na token,
 * - token firmy: dzwonek dla firmy + e-mail do właściciela, administratora i osób z uprawnieniem „KSeF”,
 * - „Mój token KSeF” osoby: dzwonek tylko dla tej osoby + e-mail do niej.
 * Gdy firma (albo osoba) ma już nowszy token ważny dłużej, nie przypominamy.
 * Znacznik „wysłane” to samo powiadomienie (type 'reminder', metadata.kind 'ksef_token_expiry' + credential_id + stage) – bez migracji.
 */

interface Cred {
  id: string
  kind: 'company_token' | 'user_token'
  company_id: string | null
  user_id: string | null
  valid_until: string | null
  encrypted?: string
}

async function managerEmails(companyId: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const { data } = await readChecked(
    supabase.from('company_users').select('role, permissions, users:user_id (email)').eq('company_id', companyId),
  )
  const emails = new Set<string>()
  for (const r of (data ?? []) as unknown as {
    role: string
    permissions: string[] | null
    users: { email: string } | null
  }[]) {
    if (!r.users?.email) continue
    const manager =
      r.role === 'company_owner' ||
      r.role === 'company_admin' ||
      effectivePermissions(r.role, r.permissions).includes('ksef')
    if (manager) emails.add(r.users.email)
  }
  return [...emails]
}

export async function runKsefTokenExpiryReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const from = new Date(Date.parse(today + 'T00:00:00Z') - 8 * DAY_MS).toISOString()
  const to = new Date(Date.parse(today + 'T00:00:00Z') + 16 * DAY_MS).toISOString()
  const { data, error } = await supabase
    .from('ksef_credentials')
    .select('id, kind, company_id, user_id, valid_until, encrypted')
    .in('kind', ['company_token', 'user_token'])
    .is('revoked_at', null)
    .not('company_id', 'is', null)
    .gte('valid_until', from)
    .lte('valid_until', to)
    .limit(1000)
  if (error) throw new Error(error.message)
  const creds = (data ?? []) as Cred[]
  const out = { checked: creds.length, sent: 0, emailed: 0, skippedRenewed: 0 }
  if (creds.length === 0) return out

  const companyIds = [...new Set(creds.map(c => c.company_id!))]
  // Nowsze tokeny tej samej firmy / osoby (odnowione wcześniej – bez przypomnienia)
  const { data: allTokens } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('id, kind, company_id, user_id, valid_until')
      .in('kind', ['company_token', 'user_token'])
      .in('company_id', companyIds)
      .is('revoked_at', null),
  )
  const { data: companies } = await readChecked(supabase.from('companies').select('id, name').in('id', companyIds))
  const names = new Map((companies ?? []).map((c: { id: string; name: string | null }) => [String(c.id), c.name ?? '']))
  const { data: prior } = await readChecked(
    supabase
      .from('client_notifications')
      .select('metadata')
      .eq('type', 'reminder')
      .eq('metadata->>kind', KSEF_TOKEN_REMINDER_TYPE)
      .in('company_id', companyIds),
  )
  const sentBy = new Map<string, Set<string>>()
  for (const n of (prior ?? []) as { metadata: { credential_id?: string; stage?: string } | null }[]) {
    const id = n.metadata?.credential_id
    if (!id || !n.metadata?.stage) continue
    if (!sentBy.has(id)) sentBy.set(id, new Set())
    sentBy.get(id)!.add(n.metadata.stage)
  }

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const managers = new Map<string, string[]>()

  for (const c of creds) {
    if (deadline && Date.now() > deadline) break
    const companyId = c.company_id!
    const days = daysUntil(c.valid_until!, today)
    const stage = dueTokenReminder(days, sentBy.get(c.id) ?? new Set())
    if (!stage) continue
    const renewed = ((allTokens ?? []) as Cred[]).some(
      t =>
        t.id !== c.id &&
        t.kind === c.kind &&
        t.company_id === companyId &&
        (c.kind === 'company_token' || String(t.user_id) === String(c.user_id)) &&
        (!t.valid_until || Date.parse(t.valid_until) > Date.parse(c.valid_until!) + 14 * DAY_MS),
    )
    if (renewed) {
      out.skippedRenewed++
      continue
    }
    const own = c.kind === 'user_token'
    const { title, body } = tokenReminderText(stage, {
      companyName: names.get(companyId) || 'firma',
      validUntil: c.valid_until!,
      own,
      days,
      cert: !!c.encrypted && openSecret(c.encrypted)?.type === 'certificate',
    })
    const link = '/integrations/ksef'
    const { error: e } = await supabase.from('client_notifications').insert({
      company_id: companyId,
      title,
      body,
      type: 'reminder',
      status: 'unread',
      assigned_to: own && c.user_id ? String(c.user_id) : null,
      metadata: { kind: KSEF_TOKEN_REMINDER_TYPE, credential_id: c.id, credential_kind: c.kind, stage, link },
    })
    if (e) {
      console.error('[ksef-token-reminders] insert failed:', e.message)
      continue
    }
    out.sent++
    if (!emailConfigured()) continue
    let to: string[] = []
    if (own && c.user_id) {
      const { data: u } = await readLogged(supabase.from('users').select('email').eq('id', c.user_id).maybeSingle())
      if (u?.email) to = [u.email]
    } else {
      if (!managers.has(companyId)) managers.set(companyId, await managerEmails(companyId))
      to = managers.get(companyId) ?? []
    }
    if (!to.length) continue
    const res = await sendEmail({
      to,
      subject: title,
      text: body,
      html: notificationEmailHtml(title, body, {
        label: own ? 'Odnów mój token KSeF' : 'Połącz z KSeF',
        url: withCompany(`${baseUrl}${link}`, companyId),
      }),
    })
    if (!('error' in res)) out.emailed++
  }
  return out
}
