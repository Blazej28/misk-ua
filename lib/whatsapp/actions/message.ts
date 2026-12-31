import { createServiceRoleClient } from '@/lib/supabase/server'
import { addMessage } from '@/lib/messages/service'
import type { WhatsAppAction } from '../router'
import { forwardVoiceToAccountant } from '@/lib/voice/forward'
import { getVoiceRow, lastVoiceFromPhone, type VoiceRow } from '@/lib/voice/store'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'
import { ensureCase } from '@/lib/messages/cases'

/** Prefiksy, po których tekst idzie do księgowej („do księgowej: …”, „wiadomość: …”). */
const PREFIX =
  /^((?:запитаи|спитаи|попроси) (?:мого |мою |нашого |нашу )?бухгалтер[а-яіїєґ]*|питання (?:до |для )?бухгалтер[а-яіїєґ]*|(?:передаи|перешли|надішли|відправ) (?:це |запис |голосове )?(?:до |для )?бухгалтер[а-яіїєґ]*|бухгалтеру|до бухгалтера|для бухгалтера|повідомлення бухгалтеру|zapytaj (?:moja |naszej |mojej )?ksiegow(?:a|ej)|przekaz (?:to |nagranie )?(?:do )?ksiegowej|do ksiegowej|napisz do ksiegowej|wiadomosc do ksiegowej|wiadomosc|ksiegowa|@ksiegowa)\s*[:,\-–]?\s*/

export const WHATSAPP_THREAD_PREFIX = 'WhatsApp'

export function stripMessagePrefix(text: string, normalized: string): string | null {
  const m = normalized.match(PREFIX)
  if (!m) return null
  // Ten sam początek w oryginalnym tekście ma tyle samo znaków (usuwamy tylko akcenty)
  return text.slice(m[0].length).trim()
}

/** Rozmowa „WhatsApp: <osoba>” w firmie: ta sama dla wszystkich wiadomości tej osoby. */
export async function whatsappThreadFor(companyId: string, user: { id: string; name: string }): Promise<string | null> {
  return accountantThreadFor(companyId, user, WHATSAPP_THREAD_PREFIX)
}

/**
 * Rozmowa „<prefiks>: <osoba>” z księgową firmy (np. „WhatsApp: …”, „Wiadomości głosowe: …”).
 * Rozmowa jest sprawą (status, przypisana księgowa, kanał odpowiedzi): WhatsApp → odpowiedź wraca na WhatsApp, reszta → panel.
 */
export async function accountantThreadFor(
  companyId: string,
  user: { id: string; name: string },
  prefix: string,
): Promise<string | null> {
  const threadId = await findOrCreateThread(companyId, user, prefix)
  if (threadId) {
    await ensureCase(threadId, {
      companyId,
      clientUserId: user.id,
      channel: prefix === WHATSAPP_THREAD_PREFIX ? 'whatsapp' : 'app',
    }).catch(e => console.error('[whatsapp/message] sprawa:', (e as Error).message))
  }
  return threadId
}

async function findOrCreateThread(
  companyId: string,
  user: { id: string; name: string },
  prefix: string,
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const subject = `${prefix}: ${user.name}`.slice(0, 200)
  // Wątki założone przed zmianą pisowni asystentki (MiSKa → MiSKa) też są „tym samym” wątkiem
  const subjects = prefix === 'MiSKa' ? [subject, `MiSKa: ${user.name}`.slice(0, 200)] : [subject]
  const { data: existing } = await supabase
    .from('message_threads')
    .select('id')
    .eq('company_id', companyId)
    .eq('created_by', user.id)
    .in('subject', subjects)
    .order('created_at', { ascending: false })
    .limit(1)
  if (existing && existing.length) return existing[0].id as string

  // Odbiorcy: księgowe firmy, a gdy ich nie ma – właściciele i administratorzy (bez nadawcy)
  const { data: members } = await supabase.from('company_users').select('user_id, role').eq('company_id', companyId)
  const others = (members ?? []).filter(m => m.user_id !== user.id)
  let recipients = others.filter(m => m.role === 'accountant').map(m => m.user_id)
  if (!recipients.length)
    recipients = others.filter(m => m.role === 'company_owner' || m.role === 'company_admin').map(m => m.user_id)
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
  whenSuspended: 'read',
  priority: 50,
  match: ctx => PREFIX.test(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const body = stripMessagePrefix(ctx.text, ctx.normalized)
    // Wiadomość głosowa („zapytaj księgową…” nagrane) albo „przekaż księgowej” po nagraniu:
    // księgowa dostaje transkrypcję i link do odsłuchu nagrania
    let voiceRows: VoiceRow[] = []
    if (ctx.voice?.ids.length)
      voiceRows = (await Promise.all(ctx.voice.ids.map(getVoiceRow))).filter((r): r is VoiceRow => !!r)
    else if (!body) {
      const last = await lastVoiceFromPhone(ctx.phone, ctx.user.id)
      if (last && !last.forwarded_at) voiceRows = [last]
    }
    if (voiceRows.length) {
      const r = await forwardVoiceToAccountant({ rows: voiceRows, companyId: ctx.company.id, user: ctx.user })
      if (r.ok) return { intent: 'message_voice', reply: VOICE_LOCALE.texts.forwardedVoice(ctx.company.name) }
      if (r.reason === 'no_recipient') {
        return {
          intent: 'message',
          reply: `У компанії ${ctx.company.name} ще немає бухгалтера чи адміністратора, якому я можу передати повідомлення.`,
        }
      }
      return { intent: 'message', reply: 'Не вдалося передати повідомлення. Спробуйте ще раз за мить.' }
    }
    if (!body)
      return {
        intent: 'message',
        reply: 'Напишіть текст після «до бухгалтера:», напр. «до бухгалтера: чи можна врахувати ноутбук у витратах?»',
      }
    const threadId = await whatsappThreadFor(ctx.company.id, ctx.user)
    if (!threadId) {
      return {
        intent: 'message',
        reply: `У компанії ${ctx.company.name} ще немає бухгалтера чи адміністратора, якому я можу передати повідомлення.`,
      }
    }
    const res = await addMessage({
      companyId: ctx.company.id,
      threadId,
      senderId: ctx.user.id,
      body: body.slice(0, 10000),
      files: [],
      needsSignature: false,
      skipWhatsAppForward: true,
      authorKind: 'client',
      channel: 'whatsapp',
    })
    if ('error' in res)
      return { intent: 'message', reply: 'Не вдалося передати повідомлення. Спробуйте ще раз за мить.' }
    return {
      intent: 'message',
      reply: `✉️ Передала повідомлення бухгалтеру (${ctx.company.name}). Відповідь прийде сюди й буде також у застосунку на вкладці «Повідомлення».`,
    }
  },
}

/** Czy tekst zaczyna się od prefiksu „do księgowej” (i podobnych) – wtedy przejmuje go ta akcja. */
export function hasMessagePrefix(normalized: string): boolean {
  return PREFIX.test(normalized)
}
