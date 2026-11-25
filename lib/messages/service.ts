import { createServiceRoleClient } from '@/lib/supabase/server'
import { fileRouteUrl } from '@/lib/storage/private-blob'
import { displayFileName, storeMessageFile } from '@/lib/messages/access'
import { forwardThreadMessageToWhatsApp } from '@/lib/whatsapp/forward'
import { after } from 'next/server'
import { notifyThreadMessage } from '@/lib/push/send'

export interface NewMessageInput {
  companyId: string
  threadId: string
  senderId: string
  body: string
  files: File[]
  needsSignature: boolean
  /** cytowana wiadomość (musi być z tej samej rozmowy – sprawdza resolveReplyTo) */
  replyToId?: string | null
  /** wiadomość przyszła z WhatsApp – nie odsyłamy jej z powrotem na WhatsApp */
  skipWhatsAppForward?: boolean
}

/**
 * Cytowana wiadomość musi istnieć w TEJ SAMEJ rozmowie (nie da się zacytować cudzej rozmowy ani firmy).
 * Zwraca id albo null, gdy brak / nie pasuje.
 */
export async function resolveReplyTo(threadId: string, raw: unknown): Promise<string | null | 'invalid'> {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string' || !/^[0-9a-f-]{36}$/.test(raw)) return 'invalid'
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('messages').select('id').eq('id', raw).eq('thread_id', threadId).maybeSingle()
  return data ? (data.id as string) : 'invalid'
}

/** Zapisuje pliki w Blob, potem wiadomość i załączniki. Zwraca id wiadomości. */
export async function addMessage(input: NewMessageInput): Promise<{ id: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const stored: { pathname: string; file: File }[] = []
  try {
    for (const file of input.files) {
      const s = await storeMessageFile(input.companyId, input.threadId, file)
      stored.push({ pathname: s.pathname, file })
    }
  } catch (e) {
    console.error('[messages] upload error:', (e as Error).message)
    return { error: 'Nie udało się przesłać pliku' }
  }

  const base = { thread_id: input.threadId, company_id: input.companyId, sender_id: input.senderId, body: input.body }
  // kolumna z migracji 037; bez cytatu nie wysyłamy jej wcale, a bez kolumny zapisujemy wiadomość bez cytatu
  let { data: msg, error } = await supabase
    .from('messages')
    .insert({ ...base, ...(input.replyToId ? { reply_to_id: input.replyToId } : {}) })
    .select('id, created_at')
    .single()
  if (error && input.replyToId && /reply_to_id/.test(error.message ?? '')) {
    ;({ data: msg, error } = await supabase.from('messages').insert(base).select('id, created_at').single())
  }
  if (error || !msg) {
    console.error('[messages] insert error:', error?.message)
    return { error: 'Nie udało się zapisać wiadomości' }
  }

  if (stored.length) {
    const { error: attErr } = await supabase.from('message_attachments').insert(
      stored.map(s => ({
        message_id: msg.id,
        thread_id: input.threadId,
        company_id: input.companyId,
        uploaded_by: input.senderId,
        file_name: displayFileName(s.file.name),
        file_path: s.pathname,
        mime_type: s.file.type,
        file_size: s.file.size,
        needs_signature: input.needsSignature,
      })),
    )
    if (attErr) {
      console.error('[messages] attachment insert error:', attErr.message)
      await supabase.from('messages').delete().eq('id', msg.id)
      return { error: 'Nie udało się zapisać załączników' }
    }
  }

  await Promise.all([
    supabase.from('message_threads').update({ last_message_at: msg.created_at }).eq('id', input.threadId),
    // nadawca przeczytał własną wiadomość
    supabase
      .from('message_thread_members')
      .update({ last_read_at: msg.created_at })
      .eq('thread_id', input.threadId)
      .eq('user_id', input.senderId),
  ])
  if (!input.skipWhatsAppForward) {
    await forwardThreadMessageToWhatsApp({
      threadId: input.threadId,
      companyId: input.companyId,
      senderId: input.senderId,
      body: input.body,
      attachments: stored.length,
    }).catch(e => console.error('[messages] WhatsApp:', (e as Error).message))
  }
  // dymek systemowy i licznik na ikonie aplikacji u pozostałych uczestników – po wysłaniu odpowiedzi
  const push = () =>
    notifyThreadMessage({
      threadId: input.threadId,
      companyId: input.companyId,
      senderId: input.senderId,
      body: input.body,
      attachments: stored.length,
      needsSignature: input.needsSignature,
    }).catch(e => console.error('[messages] push:', (e as Error).message))
  try {
    after(push)
  } catch {
    await push()
  }
  return { id: msg.id as string }
}

/** Pliki z formularza (pole "files", wiele wartości). */
export function filesFromForm(fd: FormData, field = 'files'): File[] {
  return fd.getAll(field).filter((f): f is File => typeof f === 'object' && f !== null && 'size' in f && (f as File).size > 0)
}

export function attachmentUrl(path: string | null | undefined): string | null {
  return path ? fileRouteUrl(path) : null
}

/** Imiona i nazwiska użytkowników (do wyświetlenia nadawców i uczestników). */
export async function userNames(ids: string[]): Promise<Record<string, { name: string; email: string }>> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return {}
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('users').select('id, name, email').in('id', unique)
  const out: Record<string, { name: string; email: string }> = {}
  for (const u of (data ?? []) as { id: string; name: string | null; email: string | null }[]) {
    out[u.id] = { name: u.name || u.email || 'Użytkownik', email: u.email || '' }
  }
  return out
}
