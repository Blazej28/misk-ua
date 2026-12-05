import webpush from 'web-push'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { countUnread } from '@/lib/messages/counts'
import { withCompany } from '@/lib/company-link'

/**
 * Powiadomienia push (jak w WhatsApp): dymek systemowy o nowej wiadomości i licznik na ikonie
 * zainstalowanej aplikacji, także gdy okno jest zamknięte. Klucze VAPID w zmiennych środowiskowych;
 * bez nich nic nie wysyłamy.
 */
export interface PushPayload {
  title: string
  body: string
  url: string
  /** firma, której dotyczy powiadomienie: kliknięcie otwiera aplikację w tej firmie (?firma=…) */
  companyId?: string | null
  /** liczba na ikonie aplikacji (nieprzeczytane + do podpisu); brak = bez zmiany licznika */
  badge?: number
  tag?: string
}

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null
}

let configured: boolean | null = null
function configure(): boolean {
  if (configured !== null) return configured
  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  configured = Boolean(pub && priv)
  if (configured) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://mojasuperksiegowa.pl', pub!, priv!)
  return configured
}

/** Wysyła powiadomienie na wszystkie urządzenia danej osoby; wygasłe subskrypcje usuwa. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (!configure()) return 0
  const supabase = createServiceRoleClient()
  const { data: subs } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId)
  let sent = 0
  await Promise.all(
    (subs ?? []).map(async s => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
          JSON.stringify({ ...payload, url: withCompany(payload.url, payload.companyId) }),
          { TTL: 60 * 60 * 24, urgency: 'high' },
        )
        sent++
        await supabase.from('push_subscriptions').update({ last_used_at: new Date().toISOString() }).eq('id', s.id)
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode
        if (code === 404 || code === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id)
        else console.error('[push] send error:', code, (e as Error).message)
      }
    }),
  )
  return sent
}

/**
 * Wysyła jedno powiadomienie na wszystkie zapisane urządzenia (np. komunikat o nowym adresie aplikacji).
 * Wygasłe subskrypcje usuwa. Zwraca liczbę urządzeń, na które poszło, i liczbę osób.
 */
export async function sendPushToAll(payload: PushPayload): Promise<{ devices: number; users: number; configured: boolean }> {
  if (!configure()) return { devices: 0, users: 0, configured: false }
  const supabase = createServiceRoleClient()
  const { data: subs } = await supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth')
  const users = new Set<string>()
  let devices = 0
  const list = subs ?? []
  for (let i = 0; i < list.length; i += 20) {
    await Promise.all(
      list.slice(i, i + 20).map(async s => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
            JSON.stringify(payload),
            { TTL: 60 * 60 * 24 * 3, urgency: 'normal' },
          )
          devices++
          users.add(s.user_id as string)
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode
          if (code === 404 || code === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id)
          else console.error('[push] broadcast error:', code, (e as Error).message)
        }
      }),
    )
  }
  return { devices, users: users.size, configured: true }
}

/** Skrót treści do dymka: jedna linia, max 140 znaków. */
export function previewText(body: string, attachments: number): string {
  const one = body.replace(/\s+/g, ' ').trim()
  const short = one.length > 140 ? `${one.slice(0, 139)}…` : one
  if (short) return short
  return attachments === 1 ? '📎 Załącznik' : `📎 Załączniki: ${attachments}`
}

/** Nowa wiadomość w rozmowie: powiadamia pozostałych uczestników (nie nadawcę). */
export async function notifyThreadMessage(input: {
  threadId: string
  companyId: string
  senderId: string
  body: string
  attachments: number
  needsSignature: boolean
}) {
  if (!configure()) return
  const supabase = createServiceRoleClient()
  const { data: members } = await supabase.from('message_thread_members').select('user_id').eq('thread_id', input.threadId)
  const recipients = [...new Set((members ?? []).map(m => m.user_id as string))].filter(id => id !== input.senderId)
  if (!recipients.length) return
  const { count } = await supabase.from('push_subscriptions').select('id', { count: 'exact', head: true }).in('user_id', recipients)
  if (!count) return

  const [{ data: sender }, { data: thread }] = await Promise.all([
    supabase.from('users').select('name, email').eq('id', input.senderId).maybeSingle(),
    supabase.from('message_threads').select('subject').eq('id', input.threadId).maybeSingle(),
  ])
  const who = (sender?.name as string) || (sender?.email as string) || 'Nowa wiadomość'
  const subject = String(thread?.subject ?? '').trim()
  const title = subject ? `${who} · ${subject}` : who
  const body = input.needsSignature ? `✍️ Prośba o podpis. ${previewText(input.body, input.attachments)}` : previewText(input.body, input.attachments)

  for (const userId of recipients) {
    const c = await countUnread(supabase, input.companyId, userId)
    await sendPushToUser(userId, {
      title: title.slice(0, 120),
      body,
      url: `/messages?rozmowa=${encodeURIComponent(input.threadId)}`,
      companyId: input.companyId,
      badge: c.unread + c.to_sign,
      tag: `thread-${input.threadId}`,
    })
  }
}
