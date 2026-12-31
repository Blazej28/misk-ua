import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendOrQueueWhatsApp, whatsappConfigured } from './send'
import { deliveryFromSend, type AuthorKind, type CaseDelivery } from '@/lib/messages/case-core'
import { CASE_WA } from '@/lib/messages/case-texts'

/**
 * Odpowiedź w rozmowie z WhatsAppa (Wiadomości w aplikacji) wysyłamy na WhatsApp.
 * Sprawa (migracja 218): tylko odpowiedź księgowej i tylko do klienta tej sprawy – wiadomość klienta napisana
 * w panelu nie wraca na jego WhatsApp, a inne księgowe nie dostają kopii.
 * Starsze rozmowy „WhatsApp: …” bez sprawy: jak wcześniej, do pozostałych uczestników z numerem.
 * Poza oknem 24 h idzie zatwierdzony szablon „masz wiadomość”, a treść czeka, aż osoba odpisze (zasada Meta).
 * Zwraca wynik wysyłki do klienta (do znaczka przy wiadomości) albo null, gdy nic nie wysyłano.
 */
export async function forwardThreadMessageToWhatsApp(input: {
  threadId: string
  companyId: string
  senderId: string
  body: string
  attachments: number
  authorKind?: AuthorKind
}): Promise<CaseDelivery | null> {
  if (!whatsappConfigured()) return null
  const supabase = createServiceRoleClient()
  let thread: { subject: string | null; case_channel?: string | null; client_user_id?: string | null } | null = null
  const withCase = await supabase
    .from('message_threads')
    .select('subject, case_channel, client_user_id')
    .eq('id', input.threadId)
    .maybeSingle()
  if (!withCase.error) thread = withCase.data
  else thread = (await supabase.from('message_threads').select('subject').eq('id', input.threadId).maybeSingle()).data
  if (!thread) return null

  let ids: string[]
  if (thread.client_user_id) {
    if (thread.case_channel !== 'whatsapp') return null
    if (input.senderId === thread.client_user_id || input.authorKind === 'client') return null
    ids = [thread.client_user_id]
  } else {
    if (!String(thread.subject ?? '').startsWith('WhatsApp:')) return null
    const { data: members } = await supabase
      .from('message_thread_members')
      .select('user_id')
      .eq('thread_id', input.threadId)
    ids = [...new Set((members ?? []).map(m => m.user_id as string))]
  }
  const { data: company } = await supabase.from('companies').select('name').eq('id', input.companyId).maybeSingle()
  const { data: users } = await supabase
    .from('users')
    .select('id, name, phone')
    .in('id', [...new Set([...ids, input.senderId])])
  const sender = (users ?? []).find(u => u.id === input.senderId)
  const text =
    `${CASE_WA.replyHeader((sender?.name as string) ?? CASE_WA.senderFallback, (company?.name as string) ?? null)}\n${input.body}` +
    (input.attachments ? `\n${CASE_WA.attachments(input.attachments)}` : '')
  let result: CaseDelivery | null = null
  for (const u of users ?? []) {
    if (u.id === input.senderId || !ids.includes(u.id as string)) continue
    if (!u.phone) {
      if (thread.client_user_id) result = 'app'
      continue
    }
    const r = await sendOrQueueWhatsApp({
      to: u.phone as string,
      body: text,
      companyId: input.companyId,
      companyName: (company?.name as string) ?? null,
      userName: u.name as string,
      senderLabel: (sender?.name as string) ?? CASE_WA.templateSender,
    })
    if (thread.client_user_id) result = deliveryFromSend(r)
  }
  return result
}
