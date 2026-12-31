import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { sendWhatsAppText, sessionOpen } from '@/lib/whatsapp/send'
import { AT, REMINDER_LOCALE, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import { formatLocal } from '@/lib/si-msk/reminders-core'

/**
 * Przypomnienia MiSKi: osoba mówi „przypomnij mi 18. o ZUS”, MiSKa zapisuje (tabela miska_reminders),
 * a cron co godzinę wysyła push (i WhatsApp, gdy rozmowa z MiSKą jest otwarta). Przypomnienie jest osobiste
 * (user_id), firma tylko do linku. „Cofnij” w czacie = status cancelled. Plik identyczny w PL, SK i UA.
 */

export interface MiskaReminder {
  id: string
  text: string
  remind_at: string
  link: string | null
  company_id: string | null
  status: string
}

export async function createReminder(
  supabase: SupabaseClient,
  r: { userId: string; companyId: string | null; text: string; at: Date; link?: string | null },
): Promise<MiskaReminder> {
  const { data, error } = await supabase
    .from('miska_reminders')
    .insert({
      user_id: r.userId,
      company_id: r.companyId,
      text: r.text,
      remind_at: r.at.toISOString(),
      link: r.link ?? null,
    })
    .select('id, text, remind_at, link, company_id, status')
    .single()
  if (error) throw new Error(error.message)
  return data as MiskaReminder
}

export async function listReminders(supabase: SupabaseClient, userId: string, limit = 20): Promise<MiskaReminder[]> {
  const { data, error } = await supabase
    .from('miska_reminders')
    .select('id, text, remind_at, link, company_id, status')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('remind_at')
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as MiskaReminder[]
}

/** Anulowanie tylko własnego przypomnienia, które jeszcze nie poszło. */
export async function cancelReminder(supabase: SupabaseClient, userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false
  const { data, error } = await supabase
    .from('miska_reminders')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .select('id')
  if (error) throw new Error(error.message)
  return !!data?.length
}

/** Cron: wysyła przypomnienia, których czas minął. Zwraca liczbę wysłanych. */
export async function deliverDueReminders(now = new Date()): Promise<{ sent: number; failed: number }> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('miska_reminders')
    .select('id, user_id, company_id, text, remind_at, link')
    .eq('status', 'pending')
    .lte('remind_at', now.toISOString())
    .order('remind_at')
    .limit(200)
  if (error) throw new Error(error.message)
  let sent = 0
  let failed = 0
  for (const r of data ?? []) {
    // najpierw oznaczamy (drugi przebieg crona nie wyśle drugi raz)
    const { data: claimed } = await db
      .from('miska_reminders')
      .update({ status: 'sent', sent_at: new Date().toISOString() })
      .eq('id', r.id)
      .eq('status', 'pending')
      .select('id')
    if (!claimed?.length) continue
    const when = formatLocal(r.remind_at as string, REMINDER_TZ, REMINDER_LOCALE)
    try {
      const devices = await sendPushToUser(r.user_id as string, {
        title: AT.reminderPushTitle,
        body: r.text as string,
        url: (r.link as string | null) || '/',
        companyId: (r.company_id as string | null) ?? null,
        tag: `miska-reminder-${r.id}`,
        urgent: true,
      })
      let wa = false
      const { data: u } = await db.from('users').select('phone').eq('id', r.user_id).maybeSingle()
      const phone = (u?.phone as string | null) ?? null
      if (phone && (await sessionOpen(phone).catch(() => false))) {
        const res = await sendWhatsAppText({
          to: phone,
          body: `⏰ ${AT.reminderPushTitle} (${when}): ${r.text}`,
          companyId: (r.company_id as string | null) ?? null,
          action: 'miska_reminder',
        })
        wa = res.ok
      }
      await db
        .from('miska_reminders')
        .update({ channels: { push: devices, whatsapp: wa } })
        .eq('id', r.id)
      sent++
    } catch (e) {
      failed++
      console.error('[miska-reminders] wysyłka:', (e as Error).message)
    }
  }
  return { sent, failed }
}
