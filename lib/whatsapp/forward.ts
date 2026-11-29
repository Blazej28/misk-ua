import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendOrQueueWhatsApp, whatsappConfigured } from './send'

/**
 * Odpowiedź w rozmowie „WhatsApp: …” (Wiadomości w aplikacji) wysyłamy też na WhatsApp
 * pozostałym uczestnikom, którzy mają numer przy koncie. Poza oknem 24 h idzie szablon „masz wiadomość”,
 * a treść czeka, aż osoba odpisze (zasada Meta).
 */
export async function forwardThreadMessageToWhatsApp(input: {
  threadId: string
  companyId: string
  senderId: string
  body: string
  attachments: number
}) {
  if (!whatsappConfigured()) return
  const supabase = createServiceRoleClient()
  const { data: thread } = await supabase.from('message_threads').select('subject').eq('id', input.threadId).maybeSingle()
  if (!thread || !String(thread.subject ?? '').startsWith('WhatsApp:')) return
  const [{ data: members }, { data: company }] = await Promise.all([
    supabase.from('message_thread_members').select('user_id').eq('thread_id', input.threadId),
    supabase.from('companies').select('name').eq('id', input.companyId).maybeSingle(),
  ])
  const ids = [...new Set((members ?? []).map(m => m.user_id as string))]
  const { data: users } = await supabase.from('users').select('id, name, phone').in('id', ids)
  const sender = (users ?? []).find(u => u.id === input.senderId)
  const text =
    `💬 ${sender?.name ?? 'Księgowa'}${company?.name ? ` (${company.name})` : ''}:\n${input.body}` +
    (input.attachments ? `\n📎 Załączniki: ${input.attachments} – zobacz w aplikacji, zakładka Wiadomości.` : '')
  for (const u of users ?? []) {
    if (u.id === input.senderId || !u.phone) continue
    await sendOrQueueWhatsApp({
      to: u.phone,
      body: text,
      companyId: input.companyId,
      companyName: company?.name ?? null,
      userName: u.name,
      senderLabel: sender?.name ?? 'Twojej księgowej',
    })
  }
}
