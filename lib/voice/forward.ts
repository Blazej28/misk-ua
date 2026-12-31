import { createServiceRoleClient } from '@/lib/supabase/server'
import { addMessage } from '@/lib/messages/service'
import { accountantThreadFor, whatsappThreadFor } from '@/lib/whatsapp/actions/message'
import { appUrl } from '@/lib/team-server'
import type { SessionUser } from '@/lib/session'
import { updateVoiceRows, type VoiceRow } from './store'
import { VOICE_LOCALE as L } from './voice-locale'

const FORWARD_VIEWERS = ['accountant', 'accountant_admin', 'company_owner', 'company_admin']

/**
 * Kto może odsłuchać nagranie: autor; po przekazaniu księgowej – księgowa, właściciel i administrator tej firmy.
 * Superadmin w „widoku jako” nie odsłuchuje cudzych nagrań (prywatność głosu).
 */
export async function voiceAccess(row: VoiceRow, user: SessionUser): Promise<'owner' | 'recipient' | null> {
  if (user.previewBy) return null
  if (row.user_id && row.user_id === user.id) return 'owner'
  if (!row.forwarded_at || !row.company_id) return null
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, companies!inner(deleted_at)')
    .eq('company_id', row.company_id)
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
  return ((data ?? []) as { role: string }[]).some(r => FORWARD_VIEWERS.includes(r.role)) ? 'recipient' : null
}

export function voiceLink(id: string) {
  return `${appUrl()}/wiadomosci-glosowe?id=${id}`
}

/**
 * Przekazanie nagrania i transkrypcji księgowej: wiadomość w rozmowie z księgową firmy
 * (WhatsApp → rozmowa „WhatsApp: osoba”, panel → „Wiadomości głosowe: osoba”) z linkiem do odsłuchu.
 * Sam plik nie jest kopiowany do wiadomości – zostaje w prywatnym magazynie nagrań.
 */
export async function forwardVoiceToAccountant(opts: {
  rows: VoiceRow[]
  companyId: string
  user: { id: string; name: string }
  note?: string | null
  skipWhatsAppForward?: boolean
}): Promise<{ ok: true; threadId: string } | { ok: false; reason: 'no_recipient' | 'error' }> {
  if (!opts.rows.length) return { ok: false, reason: 'error' }
  const whatsapp = opts.rows[0].source === 'whatsapp'
  const threadId = whatsapp
    ? await whatsappThreadFor(opts.companyId, opts.user)
    : await accountantThreadFor(opts.companyId, opts.user, L.texts.threadPrefix)
  if (!threadId) return { ok: false, reason: 'no_recipient' }
  const at = new Date(opts.rows[0].created_at)
  const parts = [
    `${whatsapp ? L.texts.voiceFromWhatsApp : L.texts.voiceFromPanel}, ${at.toLocaleString(L.numberLocale, { timeZone: L.timeZone, dateStyle: 'short', timeStyle: 'short' })}`,
  ]
  if (opts.note?.trim()) parts.push(`${L.texts.noteLabel}: ${opts.note.trim()}`)
  for (const r of opts.rows) {
    parts.push(`${L.texts.transcriptLabel}: „${(r.transcript ?? '–').trim()}”`)
    if (r.storage_path) parts.push(`${L.texts.listenLabel}: ${voiceLink(r.id)}`)
  }
  const res = await addMessage({
    companyId: opts.companyId,
    threadId,
    senderId: opts.user.id,
    body: parts.join('\n').slice(0, 10000),
    files: [],
    needsSignature: false,
    skipWhatsAppForward: opts.skipWhatsAppForward ?? whatsapp,
    authorKind: 'client',
    channel: whatsapp ? 'whatsapp' : 'app',
  })
  if ('error' in res) return { ok: false, reason: 'error' }
  await updateVoiceRows(
    opts.rows.map(r => r.id),
    {
      forwarded_at: new Date().toISOString(),
      forwarded_by: opts.user.id,
      forwarded_thread_id: threadId,
      company_id: opts.companyId,
    },
  )
  return { ok: true, threadId }
}
