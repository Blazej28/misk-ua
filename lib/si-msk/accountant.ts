import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { sendOrQueueWhatsApp } from '@/lib/whatsapp/send'
import { withCompany } from '@/lib/company-link'
import { accountantReplyText, type LateVerdict } from '@/lib/si-msk/accountant-core'
import type { ReplyDelivery } from '@/lib/si-msk/escalation'

const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
const ACCOUNTANT_ROLES = ['accountant', 'accountant_admin']

/** Księgowe firmy (company_users z rolą księgowej). */
export async function companyAccountants(
  supabase: SupabaseClient,
  companyId: string,
): Promise<{ id: string; email: string | null; name: string | null }[]> {
  const { data } = await supabase
    .from('company_users')
    .select('user_id')
    .eq('company_id', companyId)
    .in('role', ACCOUNTANT_ROLES)
  const ids = [...new Set((data ?? []).map(r => r.user_id as string).filter(Boolean))]
  if (!ids.length) return []
  const { data: users } = await supabase.from('users').select('id, email, name').in('id', ids)
  return (users ?? []) as { id: string; email: string | null; name: string | null }[]
}

/** Dzwonek i e-mail do księgowych firmy: klient zadał pytanie, na które MiSKa nie znała odpowiedzi. Błąd nie psuje odpowiedzi MiSKi. */
export async function notifyAccountants(
  accountants: { id: string; email: string | null }[],
  q: {
    answerId: string | null
    companyId: string
    companyName: string
    question: string
    clientName: string | null
    hasProposal: boolean
  },
) {
  try {
    if (!accountants.length) return
    const supabase = createServiceRoleClient()
    const who = q.clientName ? `${q.clientName} (${q.companyName})` : `Klient firmy ${q.companyName}`
    const body = `${who} napisał(a) na WhatsAppie, a MiSKa nie znała odpowiedzi:\n„${q.question.slice(0, 500)}”\n\n${
      q.hasProposal
        ? 'MiSKa przygotowała propozycję odpowiedzi – sprawdź ją, popraw w razie potrzeby i wyślij.'
        : 'Odpowiedz klientowi w Centrum AI.'
    }`
    const { error } = await supabase.from('client_notifications').insert(
      accountants.map(a => ({
        company_id: q.companyId,
        user_id: a.id,
        assigned_to: a.id,
        title: 'Pytanie klienta do księgowej (MiSKa)',
        body,
        type: 'system',
        status: 'unread',
        metadata: { kind: 'miska_accountant_question', answer_id: q.answerId, link: '/ai-center/pytania' },
      })),
    )
    if (error) console.error('[si-msk/accountant] powiadomienie:', error.message)
    const to = [...new Set(accountants.map(a => a.email).filter((e): e is string => !!e))]
    if (to.length && emailConfigured()) {
      const res = await sendEmail({
        to,
        subject: `Pytanie klienta do księgowej – ${q.companyName}`,
        text: body,
        html: notificationEmailHtml(`Pytanie klienta do księgowej – ${q.companyName}`, body, {
          label: 'Odpowiedz w Centrum AI',
          url: withCompany(`${baseUrl()}/ai-center/pytania`, q.companyId),
        }),
      })
      if ('error' in res) console.error('[si-msk/accountant] e-mail:', res.error)
    }
  } catch (e) {
    console.error('[si-msk/accountant] powiadomienie księgowej:', (e as Error).message)
  }
}

/** Odpowiedź księgowej wraca do klienta: WhatsApp (poza oknem 24 h szablon „mamy odpowiedź”) i dzwonek w aplikacji. */
export async function deliverAccountantReply(
  row: { id: string; company_id: string; user_id: string | null; question: string; phone: string | null },
  reply: string,
): Promise<ReplyDelivery> {
  const supabase = createServiceRoleClient()
  const body = accountantReplyText(row.question, reply)
  const delivery: ReplyDelivery = { app: false, email: false, whatsapp: null }
  if (row.user_id) {
    const { error } = await supabase.from('client_notifications').insert({
      company_id: row.company_id,
      user_id: row.user_id,
      assigned_to: row.user_id,
      title: 'Odpowiedź księgowej na Twoje pytanie',
      body,
      type: 'system',
      status: 'unread',
      metadata: { kind: 'miska_accountant_reply', answer_id: row.id },
    })
    delivery.app = !error
    if (error) console.error('[si-msk/accountant] dzwonek klienta:', error.message)
  }
  if (row.phone) {
    const { data: u } = row.user_id
      ? await supabase.from('users').select('name').eq('id', row.user_id).maybeSingle()
      : { data: null }
    const r = await sendOrQueueWhatsApp({
      to: row.phone,
      body,
      companyId: row.company_id,
      userName: (u?.name as string | null | undefined) ?? null,
      action: 'accountant_reply',
      template: 'adminAnswer',
    })
    delivery.whatsapp = !r.ok ? (r.queued ? 'window_closed' : 'failed') : r.queued ? 'queued' : 'sent'
  }
  return delivery
}

/** Kiedy ten numer ostatnio dostał przypomnienie „jestem AI i się uczę”. */
export async function lastAiNoticeAt(supabase: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('ai_assistant_answers')
    .select('created_at')
    .eq('user_id', userId)
    .eq('channel', 'whatsapp')
    .eq('ai_notice', true)
    .order('created_at', { ascending: false })
    .limit(1)
  // Brak kolumny (migracja 147 nieuruchomiona): nie dopisujemy przypomnienia
  if (error) return new Date().toISOString()
  return (data?.[0]?.created_at as string | undefined) ?? null
}

/**
 * Klient napisał później, że odpowiedź była błędna (albo trafna): ocena trafia do ostatniej odpowiedzi MiSKi
 * na WhatsAppie z tego konta (z ostatnich 7 dni), z treścią wiadomości jako komentarzem.
 */
export async function registerLateVerdict(
  supabase: SupabaseClient,
  userId: string,
  verdict: LateVerdict,
  message: string,
): Promise<void> {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const { data } = await supabase
    .from('ai_assistant_answers')
    .select('id, rating')
    .eq('user_id', userId)
    .eq('channel', 'whatsapp')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
  const prev = data?.[0]
  if (!prev) return
  if (verdict === 'dobra' && prev.rating !== null) return
  const { error } = await supabase
    .from('ai_assistant_answers')
    .update({
      rating: verdict === 'zla' ? -1 : 1,
      rated_at: new Date().toISOString(),
      rating_source: 'whatsapp_late',
      ...(verdict === 'zla' ? { comment: `Klient na WhatsAppie: ${message.slice(0, 900)}`, reviewed_at: null } : {}),
    })
    .eq('id', prev.id)
  if (error) console.error('[si-msk/accountant] późna ocena:', error.message)
}
