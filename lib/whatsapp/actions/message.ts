import { createServiceRoleClient } from '@/lib/supabase/server'
import { addMessage } from '@/lib/messages/service'
import type { WhatsAppAction } from '../router'

/** Prefiksy, po których tekst idzie do księgowej („do księgowej: …”, „wiadomość: …”). */
const PREFIX = /^(бухгалтеру|до бухгалтера|для бухгалтера|повідомлення бухгалтеру|do ksiegowej|napisz do ksiegowej|wiadomosc do ksiegowej|wiadomosc|ksiegowa|@ksiegowa)\s*[:,\-–]?\s*/

export const WHATSAPP_THREAD_PREFIX = 'WhatsApp'

export function stripMessagePrefix(text: string, normalized: string): string | null {
  const m = normalized.match(PREFIX)
  if (!m) return null
  // Ten sam początek w oryginalnym tekście ma tyle samo znaków (usuwamy tylko akcenty)
  return text.slice(m[0].length).trim()
}

/** Rozmowa „WhatsApp: <osoba>” w firmie: ta sama dla wszystkich wiadomości tej osoby. */
export async function whatsappThreadFor(companyId: string, user: { id: string; name: string }): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const subject = `${WHATSAPP_THREAD_PREFIX}: ${user.name}`.slice(0, 200)
  const { data: existing } = await supabase
    .from('message_threads')
    .select('id')
    .eq('company_id', companyId)
    .eq('created_by', user.id)
    .eq('subject', subject)
    .order('created_at', { ascending: false })
    .limit(1)
  if (existing && existing.length) return existing[0].id as string

  // Odbiorcy: księgowe firmy, a gdy ich nie ma – właściciele i administratorzy (bez nadawcy)
  const { data: members } = await supabase.from('company_users').select('user_id, role').eq('company_id', companyId)
  const others = (members ?? []).filter(m => m.user_id !== user.id)
  let recipients = others.filter(m => m.role === 'accountant').map(m => m.user_id)
  if (!recipients.length) recipients = others.filter(m => m.role === 'company_owner' || m.role === 'company_admin').map(m => m.user_id)
  recipients = [...new Set(recipients)]
  if (!recipients.length) return null

  const { data: thread, error } = await supabase
    .from('message_threads')
    .insert({ company_id: companyId, subject, created_by: user.id })
    .select('id')
    .single()
  if (error || !thread) return null
  const { error: memErr } = await supabase
    .from('message_thread_members')
    .insert([user.id, ...recipients].map(user_id => ({ thread_id: thread.id, user_id })))
  if (memErr) {
    await supabase.from('message_threads').delete().eq('id', thread.id)
    return null
  }
  return thread.id as string
}

export const messageAction: WhatsAppAction = {
  key: 'message',
  priority: 50,
  match: ctx => PREFIX.test(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const body = stripMessagePrefix(ctx.text, ctx.normalized)
    if (!body) return { intent: 'message', reply: 'Napisz treść po „do księgowej:”, np. „do księgowej: czy mogę odliczyć laptop?”' }
    const threadId = await whatsappThreadFor(ctx.company.id, ctx.user)
    if (!threadId) {
      return { intent: 'message', reply: `W firmie ${ctx.company.name} nie ma jeszcze księgowej ani administratora, do którego mogę przekazać wiadomość.` }
    }
    const res = await addMessage({
      companyId: ctx.company.id,
      threadId,
      senderId: ctx.user.id,
      body: body.slice(0, 10000),
      files: [],
      needsSignature: false,
      skipWhatsAppForward: true,
    })
    if ('error' in res) return { intent: 'message', reply: 'Nie udało się przekazać wiadomości. Spróbuj ponownie za chwilę.' }
    return {
      intent: 'message',
      reply: `✉️ Przekazałem wiadomość do księgowej (${ctx.company.name}). Odpowiedź przyjdzie tutaj i będzie też w aplikacji w zakładce Wiadomości.`,
    }
  },
}
