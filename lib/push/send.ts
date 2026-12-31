import webpush from 'web-push'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { countUnread } from '@/lib/messages/counts'
import { withCompany } from '@/lib/company-link'
import { APP_LOCALE } from '@/lib/country'
import { isNightHours, isQuietMode, shouldSendPush } from '@/lib/push/quiet'
import { isRecoveryMode } from '@/lib/kopie/tryb-odtworzenia'
import { allRows } from '@/lib/supabase/fetch-all'

/** Limit wysyłki do usługi push przeglądarki (web-push bez niego czeka bez końca). */
const PUSH_TIMEOUT_MS = 10_000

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
  /**
   * Pilne (termin, podpis, zatwierdzenie, bezpieczeństwo, własne przypomnienie): idzie także w trybie spokojnym.
   * Bez tego znacznika osoba z trybem spokojnym nie dostaje dymka – powiadomienie czeka w aplikacji.
   */
  urgent?: boolean
  /**
   * Wiadomość napisana przez człowieka (rozmowa w Wiadomościach): idzie także w ciszy nocnej (21:00–7:00).
   * Bez tego znacznika automatyczne powiadomienie w nocy czeka w aplikacji, rano przychodzi zbiorcze „Nowe w nocy”.
   */
  direct?: boolean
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

/** Pola wysyłane do przeglądarki (bez znaczników „pilne” i „od człowieka”, które decydują tylko po stronie serwera). */
function payloadFields(p: PushPayload): Omit<PushPayload, 'urgent' | 'direct'> {
  const { urgent: _urgent, direct: _direct, ...rest } = p
  return { ...rest, title: tidyPushText(rest.title), body: tidyPushText(rest.body) }
}

const LEGAL_FORMS: [RegExp, string][] = [
  [/spółka z ograniczoną odpowiedzialnością/giu, 'sp. z o.o.'],
  [/spółka akcyjna/giu, 'S.A.'],
  [/spółka komandytowo[- ]akcyjna/giu, 'S.K.A.'],
  [/spółka komandytowa/giu, 'sp.k.'],
  [/spółka jawna/giu, 'sp.j.'],
  [/spółka cywilna/giu, 's.c.'],
  [/spółka partnerska/giu, 'sp.p.'],
]
/** Skróty pisane wielkimi literami, które zostają bez zmian. */
const KEEP_UPPER = new Set(['CEIDG', 'REGON', 'KSEF', 'IBAN', 'BLIK', 'SWIFT', 'PEPPOL'])

/**
 * Treść dymka bez „krzyku”: pełne formy prawne skrócone (sp. z o.o., S.A.), nazwy WIELKIMI LITERAMI
 * zamienione na zwykłe (Fachowcy, Dopieszczanie Wnętrz). Chrome na Androidzie ocenia treść dymków
 * i takie napisy (zwłaszcza z nazwą banku) częściej oznacza jako „Możliwy spam”.
 */
export function tidyPushText(text: string): string {
  let t = text
  for (const [re, short] of LEGAL_FORMS) t = t.replace(re, short)
  t = t.replace(/(?<!\p{L})\p{Lu}{4,}(?!\p{L})/gu, w =>
    KEEP_UPPER.has(w) ? w : w.charAt(0) + w.slice(1).toLocaleLowerCase(APP_LOCALE),
  )
  return t.replace(/[ \t]{2,}/g, ' ').trim()
}

/** Wysyła powiadomienie na wszystkie urządzenia danej osoby; wygasłe subskrypcje usuwa. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (isRecoveryMode() || !configure()) return 0
  const supabase = createServiceRoleClient()
  // Cisza nocna: automatyczne powiadomienia w nocy czekają w aplikacji (rano jedno zbiorcze „Nowe w nocy”).
  const night = isNightHours()
  if (!shouldSendPush({ quiet: false, urgent: payload.urgent, direct: payload.direct, night })) return 0
  // Tryb spokojny: preferencję czytamy tylko dla zwykłych powiadomień (pilne idą zawsze).
  const quiet = payload.urgent ? false : await isQuietMode(supabase, userId)
  if (!shouldSendPush({ quiet, urgent: payload.urgent, direct: payload.direct, night })) return 0
  const { data: subs } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId)
  let sent = 0
  await Promise.all(
    (subs ?? []).map(async s => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
          JSON.stringify({ ...payloadFields(payload), url: withCompany(payload.url, payload.companyId) }),
          // Zwykłe powiadomienie, które nie dotarło w 6 h (telefon wyłączony), nie przychodzi później w nocy.
          payload.urgent
            ? { TTL: 60 * 60 * 24, urgency: 'high', timeout: PUSH_TIMEOUT_MS }
            : { TTL: 60 * 60 * 6, urgency: 'normal', timeout: PUSH_TIMEOUT_MS },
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
export async function sendPushToAll(
  payload: PushPayload,
): Promise<{ devices: number; users: number; configured: boolean }> {
  if (isRecoveryMode() || !configure()) return { devices: 0, users: 0, configured: false }
  const supabase = createServiceRoleClient()
  const { data: subs } = await allRows(
    supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth'),
  )
  const users = new Set<string>()
  let devices = 0
  const list = subs ?? []
  for (let i = 0; i < list.length; i += 20) {
    await Promise.all(
      list.slice(i, i + 20).map(async s => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
            JSON.stringify(payloadFields(payload)),
            { TTL: 60 * 60 * 24 * 3, urgency: 'normal', timeout: PUSH_TIMEOUT_MS },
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
  const { data: members } = await allRows(
    supabase.from('message_thread_members').select('user_id').eq('thread_id', input.threadId),
    { key: ['thread_id', 'user_id'] },
  )
  const recipients = [...new Set((members ?? []).map(m => m.user_id as string))].filter(id => id !== input.senderId)
  if (!recipients.length) return
  const { count } = await supabase
    .from('push_subscriptions')
    .select('id', { count: 'exact', head: true })
    .in('user_id', recipients)
  if (!count) return

  const [{ data: sender }, { data: thread }] = await Promise.all([
    supabase.from('users').select('name, email').eq('id', input.senderId).maybeSingle(),
    supabase.from('message_threads').select('subject').eq('id', input.threadId).maybeSingle(),
  ])
  const who = (sender?.name as string) || (sender?.email as string) || 'Nowa wiadomość'
  const subject = String(thread?.subject ?? '').trim()
  const title = subject ? `${who} · ${subject}` : who
  const body = input.needsSignature
    ? `✍️ Prośba o podpis. ${previewText(input.body, input.attachments)}`
    : previewText(input.body, input.attachments)

  for (const userId of recipients) {
    const c = await countUnread(supabase, input.companyId, userId)
    await sendPushToUser(userId, {
      title: title.slice(0, 120),
      body,
      url: `/messages?rozmowa=${encodeURIComponent(input.threadId)}`,
      companyId: input.companyId,
      badge: c.unread + c.to_sign,
      tag: `thread-${input.threadId}`,
      urgent: input.needsSignature,
      direct: true,
    })
  }
}
