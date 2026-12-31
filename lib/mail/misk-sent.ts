import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Zakładka „Wysłane” w skrzynce adresu MiSK: nowe wiadomości z kontakt@ (tabela misk_sent_mail, migracja 423)
 * i odpowiedzi na maile (email_inbound_log.reply_text) – razem, od najnowszych.
 */
export interface MiskSentItem {
  id: string
  kind: 'new' | 'reply'
  at: string
  to: string[]
  subject: string
  text: string
  /** przy odpowiedzi – mail, na który odpowiedziano (otwiera się w skrzynce) */
  logId: string | null
}

export async function saveMiskSent(o: {
  companyId: string
  userId: string
  to: string[]
  subject: string
  text: string
  providerId: string | null
}): Promise<void> {
  const { error } = await createServiceRoleClient()
    .from('misk_sent_mail')
    .insert({
      company_id: o.companyId,
      user_id: o.userId,
      to_emails: o.to.slice(0, 50),
      subject: o.subject.slice(0, 300),
      body: o.text.slice(0, 20000),
      provider_id: o.providerId,
    })
  // bez tabeli (migracja jeszcze nie weszła) wysyłka działa dalej – tylko nie ma historii
  if (error) console.warn('[misk-sent] zapis wysłanej wiadomości:', error.message)
}

/** Łączy obie listy od najnowszych i przycina do `limit`. */
export function mergeSent(a: MiskSentItem[], b: MiskSentItem[], limit: number): MiskSentItem[] {
  return [...a, ...b].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0)).slice(0, limit)
}

export async function listMiskSent(companyId: string, limit = 50): Promise<MiskSentItem[]> {
  const db = createServiceRoleClient()
  const n = Math.min(Math.max(limit, 1), 200)
  const [news, replies] = await Promise.all([
    db
      .from('misk_sent_mail')
      .select('id, created_at, to_emails, subject, body')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(n),
    db
      .from('email_inbound_log')
      .select('id, replied_at, from_email, subject, reply_text')
      .eq('company_id', companyId)
      .not('replied_at', 'is', null)
      .order('replied_at', { ascending: false })
      .limit(n),
  ])
  const a: MiskSentItem[] = (
    (news.data ?? []) as {
      id: string
      created_at: string
      to_emails: string[] | null
      subject: string | null
      body: string | null
    }[]
  ).map(r => ({
    id: `n-${r.id}`,
    kind: 'new',
    at: r.created_at,
    to: r.to_emails ?? [],
    subject: r.subject ?? '',
    text: r.body ?? '',
    logId: null,
  }))
  const b: MiskSentItem[] = (
    (replies.data ?? []) as {
      id: string
      replied_at: string
      from_email: string | null
      subject: string | null
      reply_text: string | null
    }[]
  ).map(r => ({
    id: `r-${r.id}`,
    kind: 'reply',
    at: r.replied_at,
    to: r.from_email ? [r.from_email] : [],
    subject: r.subject ? (/^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`) : 'Re:',
    text: r.reply_text ?? '',
    logId: r.id,
  }))
  return mergeSent(a, b, n)
}
