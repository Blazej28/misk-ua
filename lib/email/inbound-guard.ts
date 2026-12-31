import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { bareEmail } from './inbound-core'
import {
  AUTO_BLOCK_HOURS,
  GLOBAL_ALERT,
  GUARD_RETENTION_DAYS,
  blockMatches,
  probeBlockTarget,
  senderDomain,
} from './inbound-guard-core'

/**
 * Ochrona adresów firm (…@pl.misk.work) – część z bazą. Zasady i progi: inbound-guard-core.ts.
 * Tabele (migracja 345): email_inbound_rejected (historia odrzuconych), email_inbound_global_block (blokady dla
 * wszystkich firm), email_inbound_quarantine (maile czekające na decyzję administracji w /nimda/poczta).
 * Bez migracji wszystko tu działa „na sucho” (błędy tabel są pomijane), więc odbiór maili się nie psuje.
 */

export type RejectReason = 'unknown_address' | 'blocked' | 'dangerous_file' | 'quarantine_rejected'

const hourAgo = () => new Date(Date.now() - 3600_000).toISOString()

/** Blokada nadawcy obowiązująca we wszystkich firmach (adres albo domena); null = brak. */
export async function globalBlockFor(fromEmail: string): Promise<string | null> {
  const from = bareEmail(fromEmail)
  const domain = senderDomain(from)
  if (!from) return null
  const labels = domain.split('.')
  const candidates = [from, ...labels.slice(0, -1).map((_, i) => `@${labels.slice(i).join('.')}`)]
  const { data, error } = await createServiceRoleClient()
    .from('email_inbound_global_block')
    .select('sender, expires_at')
    .in('sender', candidates)
  if (error || !data) return null
  const now = Date.now()
  const hit = data.find(
    r => (!r.expires_at || new Date(String(r.expires_at)).getTime() > now) && blockMatches(from, String(r.sender)),
  )
  if (!hit) return null
  // Licznik zatrzymanych maili (do panelu)
  await createServiceRoleClient()
    .rpc('email_inbound_block_hit', { p_sender: String(hit.sender) })
    .then(
      () => null,
      () => null,
    )
  return String(hit.sender)
}

/** Zapis maila, który nie trafił do żadnej firmy (historia w /nimda/poczta). */
export async function recordRejected(o: {
  emailId: string
  fromEmail: string
  recipients: string[]
  reason: RejectReason
  subject?: string | null
  companyId?: string | null
  detail?: string | null
}) {
  const supabase = createServiceRoleClient()
  const from = bareEmail(o.fromEmail).slice(0, 300)
  const rows = (o.recipients.length ? o.recipients : ['']).slice(0, 20).map(r => ({
    email_id: o.emailId.slice(0, 200),
    from_email: from,
    from_domain: senderDomain(from).slice(0, 200),
    recipient: r.slice(0, 200),
    reason: o.reason,
    subject: o.subject ? String(o.subject).slice(0, 300) : null,
    company_id: o.companyId ?? null,
    detail: o.detail ? o.detail.slice(0, 1000) : null,
  }))
  const { error } = await supabase.from('email_inbound_rejected').insert(rows)
  if (error) console.error('[email-guard] zapis:', error.message)
  // Sprzątanie raz na ok. 50 wpisów: historia i kwarantanna starsze niż 90 dni
  if (Math.random() < 0.02) {
    const old = new Date(Date.now() - GUARD_RETENTION_DAYS * 86400_000).toISOString()
    await supabase.from('email_inbound_rejected').delete().lt('created_at', old)
    await supabase.from('email_inbound_quarantine').delete().lt('created_at', old).neq('status', 'pending')
    await supabase.from('email_inbound_global_block').delete().lt('expires_at', old)
  }
}

/**
 * Po mailu na nieistniejący adres: czy to zgadywanie adresów? Gdy nadawca (albo firmowa domena) trafił w ostatniej
 * godzinie w wiele różnych nieistniejących adresów – blokada na 24 h i push do administracji. Zwraca blokadę albo null.
 */
export async function checkAddressProbing(fromEmail: string): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const from = bareEmail(fromEmail)
  const domain = senderDomain(from)
  const since = hourAgo()
  const distinct = async (col: 'from_email' | 'from_domain', v: string) => {
    if (!v) return 0
    const { data } = await supabase
      .from('email_inbound_rejected')
      .select('recipient')
      .eq(col, v)
      .eq('reason', 'unknown_address')
      .gte('created_at', since)
      .limit(1000)
    return new Set((data ?? []).map(r => String(r.recipient))).size
  }
  const [bySender, byDomain] = await Promise.all([distinct('from_email', from), distinct('from_domain', domain)])
  const target = probeBlockTarget({ fromEmail: from, distinctFromSender: bySender, distinctFromDomain: byDomain })

  // Alarm, gdy w ostatniej godzinie przyszło bardzo dużo maili na nieistniejące adresy (od wszystkich)
  const { count } = await supabase
    .from('email_inbound_rejected')
    .select('id', { count: 'exact', head: true })
    .eq('reason', 'unknown_address')
    .gte('created_at', since)
  if (count === GLOBAL_ALERT)
    await notifySuperadmins(
      `Poczta: ${GLOBAL_ALERT} maili na nieistniejące adresy w godzinę`,
      'Ktoś może zgadywać adresy firm. Sprawdź „Ochrona poczty”.',
      'email-guard-alert',
    )

  if (!target) return null
  const { data: existing } = await supabase
    .from('email_inbound_global_block')
    .select('sender, expires_at')
    .eq('sender', target)
    .maybeSingle()
  if (existing && (!existing.expires_at || new Date(String(existing.expires_at)).getTime() > Date.now())) return null
  const { error } = await supabase.from('email_inbound_global_block').upsert(
    {
      sender: target,
      reason: `Zgadywanie adresów: ${target.startsWith('@') ? byDomain : bySender} różnych nieistniejących adresów w godzinę`,
      created_by: 'auto',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + AUTO_BLOCK_HOURS * 3600_000).toISOString(),
      hits: 0,
    },
    { onConflict: 'sender' },
  )
  if (error) {
    console.error('[email-guard] blokada:', error.message)
    return null
  }
  await notifySuperadmins(
    `Poczta: zablokowano ${target} na ${AUTO_BLOCK_HOURS} h`,
    'Nadawca zgadywał adresy firm (wiele maili na nieistniejące adresy).',
    `email-guard-block-${target}`,
  )
  return target
}

/** Ile maili od tego nadawcy przyszło w ostatniej godzinie (do wszystkich firm, także w kwarantannie). */
export async function recentMailsFromSender(fromEmail: string): Promise<number> {
  const from = bareEmail(fromEmail)
  if (!from) return 0
  const supabase = createServiceRoleClient()
  const since = hourAgo()
  const [a, b] = await Promise.all([
    supabase
      .from('email_inbound_log')
      .select('id', { count: 'exact', head: true })
      .eq('from_email', from)
      .gte('created_at', since),
    supabase
      .from('email_inbound_quarantine')
      .select('id', { count: 'exact', head: true })
      .eq('from_email', from)
      .gte('created_at', since),
  ])
  return (a.count ?? 0) + (b.count ?? 0)
}

/**
 * Mail do kwarantanny: firma go nie widzi (bez powiadomienia, bez zapisu plików), dopóki administracja
 * w /nimda/poczta nie kliknie „Wpuść”. Zwraca false, gdy tabeli nie ma (wtedy mail idzie normalnie).
 */
export async function quarantineEmail(o: {
  emailId: string
  companyId: string
  companyName: string
  token: string
  fromEmail: string
  subject: string
  messageId: string | null
  reasons: string[]
  auth: string
  body: string | null
  attachmentList: unknown
}): Promise<boolean> {
  const { error } = await createServiceRoleClient()
    .from('email_inbound_quarantine')
    .upsert(
      {
        email_id: o.emailId.slice(0, 200),
        company_id: o.companyId,
        token: o.token.slice(0, 100),
        from_email: bareEmail(o.fromEmail).slice(0, 300),
        subject: o.subject.slice(0, 300),
        message_id: o.messageId ? o.messageId.slice(0, 500) : null,
        reasons: o.reasons.slice(0, 20).map(r => r.slice(0, 300)),
        auth: o.auth.slice(0, 200),
        body_text: o.body ? o.body.slice(0, 20_000) : null,
        attachment_list: o.attachmentList ?? null,
      },
      { onConflict: 'email_id,company_id', ignoreDuplicates: true },
    )
  if (error) {
    console.error('[email-guard] kwarantanna:', error.message)
    return false
  }
  await notifySuperadmins(
    `Poczta: mail w kwarantannie (${o.companyName || o.token})`,
    `Od ${o.fromEmail || 'nieznanego nadawcy'}: ${o.reasons[0] ?? ''}`.slice(0, 200),
    `email-guard-q-${o.emailId}`,
  )
  return true
}

/** Push do superadminów (link do panelu „Ochrona poczty”). */
export async function notifySuperadmins(title: string, body: string, tag: string) {
  try {
    const { data } = await createServiceRoleClient().from('users').select('id').eq('role', 'super_admin').limit(10)
    const { sendPushToUser } = await import('@/lib/push/send')
    await Promise.all(
      (data ?? []).map(u =>
        sendPushToUser(String(u.id), {
          title: title.slice(0, 120),
          body,
          url: '/nimda/poczta',
          tag,
          urgent: true,
        }).catch(() => 0),
      ),
    )
  } catch (e) {
    console.error('[email-guard] push:', (e as Error).message)
  }
}

// ——— Panel administracji (/nimda/poczta) ———

export interface QuarantineRow {
  id: string
  created_at: string
  company_id: string
  company_name: string | null
  token: string
  from_email: string | null
  subject: string | null
  reasons: string[]
  auth: string | null
  body_text: string | null
  attachment_list: { name: string; size: number | null; type: string }[] | null
  status: 'pending' | 'released' | 'rejected'
  decided_at: string | null
  decided_by_name: string | null
}

export interface RejectedRow {
  id: string
  created_at: string
  from_email: string | null
  recipient: string | null
  reason: RejectReason
  subject: string | null
  company_id: string | null
  detail: string | null
}

export interface BlockRow {
  sender: string
  reason: string | null
  created_at: string
  created_by: string | null
  expires_at: string | null
  hits: number
}

export async function guardOverview(days: number) {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 90) * 86400_000).toISOString()
  const [q, r, b] = await Promise.all([
    supabase
      .from('email_inbound_quarantine')
      .select(
        'id, created_at, company_id, token, from_email, subject, reasons, auth, body_text, attachment_list, status, decided_at, decided_by',
      )
      .or(`status.eq.pending,created_at.gte."${since}"`)
      .order('created_at', { ascending: false })
      .limit(300),
    allRows(
      supabase
        .from('email_inbound_rejected')
        .select('id, created_at, from_email, recipient, reason, subject, company_id, detail')
        .gte('created_at', since)
        .order('created_at', { ascending: false }),
    ),
    supabase
      .from('email_inbound_global_block')
      .select('sender, reason, created_at, created_by, expires_at, hits')
      .order('created_at', { ascending: false })
      .limit(500),
  ])
  if (q.error && r.error) return { error: 'Brak tabel ochrony poczty (migracja 345 jeszcze nie weszła).' }
  const qRows = (q.data ?? []) as (Omit<QuarantineRow, 'company_name' | 'decided_by_name'> & {
    decided_by: string | null
  })[]
  const companyIds = [...new Set(qRows.map(x => x.company_id))]
  const userIds = [...new Set(qRows.map(x => x.decided_by).filter((x): x is string => !!x))]
  const [companies, users] = await Promise.all([
    companyIds.length
      ? supabase.from('companies').select('id, name').in('id', companyIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    userIds.length
      ? supabase.from('users').select('id, name').in('id', userIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ])
  const cName = new Map((companies.data ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const uName = new Map((users.data ?? []).map(u => [String(u.id), String(u.name ?? '')]))
  const quarantine: QuarantineRow[] = qRows.map(({ decided_by, ...x }) => ({
    ...x,
    company_name: cName.get(x.company_id) ?? null,
    decided_by_name: decided_by ? (uName.get(decided_by) ?? null) : null,
  }))
  const now = Date.now()
  const blocks = ((b.data ?? []) as BlockRow[]).filter(x => !x.expires_at || new Date(x.expires_at).getTime() > now)
  return { quarantine, rejected: (r.data ?? []) as RejectedRow[], blocks }
}

/** Ręczna blokada / odblokowanie nadawcy dla wszystkich firm. */
export async function setGlobalBlock(
  value: string,
  blocked: boolean,
  by: string,
  reason?: string,
): Promise<{ sender: string } | { error: string }> {
  const raw = bareEmail(String(value ?? '')).replace(/\s+/g, '')
  const sender = raw.includes('@') && !raw.startsWith('@') ? raw : raw ? `@${raw.replace(/^@/, '')}` : ''
  if (!/^[^@\s]*@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(sender))
    return { error: 'Wpisz adres (jan@firma.pl) albo domenę (@firma.pl).' }
  const supabase = createServiceRoleClient()
  const { error } = blocked
    ? await supabase.from('email_inbound_global_block').upsert(
        {
          sender,
          reason: (reason || 'Zablokowany ręcznie przez administrację').slice(0, 300),
          created_by: by,
          created_at: new Date().toISOString(),
          expires_at: null,
          hits: 0,
        },
        { onConflict: 'sender' },
      )
    : await supabase.from('email_inbound_global_block').delete().eq('sender', sender)
  if (error) return { error: 'Nie udało się zapisać blokady.' }
  return { sender }
}
