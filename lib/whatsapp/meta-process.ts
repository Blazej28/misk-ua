/**
 * Obsługa wiadomości z webhooka Meta Cloud API (WhatsApp) – przeniesiona z trasy /api/whatsapp/meta-webhook,
 * żeby przerwaną obsługę dało się wznowić z crona (audyt architektury 20.12.2026 A-08).
 */
import { isMissingTable } from '@/lib/db-missing'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { handleIncomingWhatsApp, storeIncomingMedia, type IncomingMedia } from '@/lib/whatsapp/incoming'
import { deliverWhatsApp, flushQueuedWhatsApp, saveOutgoingWhatsApp, sendWhatsAppText } from '@/lib/whatsapp/send'
import { isTemplateButtonReply } from '@/lib/whatsapp/templates'
import {
  isVoiceMedia,
  MAX_VOICE_BYTES,
  transcribeVoice,
  VOICE_FAILED_TEXT,
  type VoiceUsage,
} from '@/lib/whatsapp/voice'
import {
  isKnownPhone,
  VOICE_LIMIT_TEXT,
  VOICE_LIMITS,
  voiceAllowed,
  voiceLimitNoticeDue,
} from '@/lib/whatsapp/voice-limit'
import { saveVoiceRecording } from '@/lib/voice/store'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'
import { handleSuperAdminWhatsApp } from '@/lib/whatsapp/superadmin'
import { applyProviderStatus, routeMetaToCompany } from '@/lib/client-comm/inbound'
import { isSuperAdminCommand, SA_REDACTED_IN, SA_REDACTED_OUT } from '@/lib/whatsapp/superadmin-core'
import {
  MAX_MEDIA_BYTES,
  fromMetaWaId,
  isValidMetaSignature,
  metaDownloadMedia,
  metaFetchMedia,
  metaFromNumber,
  metaMarkRead,
  parseMetaWebhook,
  verifyMetaChallenge,
  type MetaIncomingMessage,
  type MetaStatus,
} from '@/lib/whatsapp/meta'
import { META_MESSAGE_MAX_AGE_MS, metaStatusesNotToOverwrite, webhookTooOld } from '@/lib/webhooks/replay'

/**
 * Zajęcie wiadomości z webhooka przed odpowiedzią 200 (audyt PERF-10). Zwraca te, które obsługujemy my; błąd bazy
 * rzuca – trasa odda 5xx i Meta ponowi webhook.
 */
export async function claimMessages(
  messages: MetaIncomingMessage[],
): Promise<{ mine: MetaIncomingMessage[]; error: string | null }> {
  const supabase = createServiceRoleClient()
  const mine: MetaIncomingMessage[] = []
  for (const m of messages) {
    if (!m.id || !m.from) continue
    try {
      if (await claimIncoming(supabase, m)) mine.push(m)
    } catch (e) {
      // Zajęte wcześniej i tak obsługujemy – ponowiony webhook je pominie
      return { mine, error: (e as Error).message }
    }
  }
  return { mine, error: null }
}

/** `claimed` – wiadomość zajęta już w trasie webhooka; `resume` – wznowienie z crona. */
export async function processMessage(msg: MetaIncomingMessage, opts: { resume?: boolean; claimed?: boolean } = {}) {
  const r = await processMessageInner(msg, opts)
  // Zajęcie należy do innej, trwającej obsługi tej wiadomości – nie ruszamy go
  if (r === NOT_MINE) return
  // Obsługa skończona (także gdy wiadomość została świadomie pominięta): zajęcie „done”, bez kopii treści.
  // Gdy funkcja zginie wcześniej, zajęcie zostaje „processing” i cron /api/cron/domykanie wznowi obsługę.
  if (msg.id) await markClaimDone(msg.id)
}

const NOT_MINE = Symbol('not-mine')

async function processMessageInner(
  msg: MetaIncomingMessage,
  opts: { resume?: boolean; claimed?: boolean },
): Promise<unknown> {
  let m = msg
  const startTime = Date.now()
  const supabase = createServiceRoleClient()
  if (!m.id || !m.from) return
  // Powtórka starego webhooka (podpis Meta nie ma czasu): po oknie zajęć wiadomość przeszłaby drugi raz
  if (!opts.resume && webhookTooOld(m.timestamp, META_MESSAGE_MAX_AGE_MS)) {
    console.warn('[whatsapp/meta-webhook] pominięto starą wiadomość (powtórka?)', m.id)
    return
  }

  // Wiadomość klienta na numer FIRMY (nie MiSKi): tylko do historii klienta tej firmy, nigdy do MiSKi AI ani księgowej
  const toCompany = await routeMetaToCompany(m).catch(e => {
    console.error('[whatsapp/meta-webhook] numer firmy:', (e as Error).message)
    // Błąd bazy: wiadomości na inny numer niż MiSKi nie oddajemy MiSKi (mogłaby to być wiadomość klienta firmy).
    // Zajęta wiadomość czeka na wznowienie z crona, zamiast przepaść.
    const other =
      !!m.phoneNumberId &&
      !!process.env.META_WA_PHONE_NUMBER_ID &&
      m.phoneNumberId !== process.env.META_WA_PHONE_NUMBER_ID
    if (other && (opts.claimed || opts.resume)) throw e
    return other
  })
  if (toCompany) return

  // Wznowienie po zapisie wiadomości: część pracy mogła się już wykonać (faktura, wiadomość do księgowej), więc nie
  // powtarzamy jej, tylko mówimy osobie, że obsługa się przerwała (audyt 29.12.2026, PERF-02)
  if (opts.resume && (await tellInterrupted(supabase, m))) return

  // Idempotencja: Meta ponawia webhook, gdy nie dostanie 200 – tej samej wiadomości nie przetwarzamy drugi raz.
  // Zajęcie wpisem z kluczem głównym (migracja 332): dwie równoległe dostawy nie przejdą obie (F-12, przegląd 15.12).
  // Wznowienie z crona: zajęcie już jest (przejęte warunkowo w resumeStuckWhatsApp)
  if (!opts.resume && !opts.claimed && !(await claimIncoming(supabase, m))) return NOT_MINE

  const from = fromMetaWaId(m.from)
  const to = metaFromNumber(m.displayNumber)

  // Przeczytane + „pisze…” od razu – zamiast osobnej wiadomości „sprawdzam, odpowiem za chwilę”
  await metaMarkRead(m.id, { typing: true }).catch(() => false)

  // Tryb superadmina („SA …”): tylko z numeru konta super_admin; inaczej zwykła ścieżka
  if (isSuperAdminCommand(m.text) && (await processSuperAdmin(m, from, to, startTime))) return

  // Osoba odpisała, więc okno 24 h jest otwarte: najpierw wysyłamy wiadomości czekające w kolejce
  const queued = await flushQueuedWhatsApp(from).catch(e => {
    console.error('[whatsapp/meta-webhook] kolejka:', (e as Error).message)
    return { sent: 0, companyId: null, companyName: null }
  })
  // Kliknięcie przycisku z szablonu („Pokaż wiadomość”) to prośba o te wiadomości, nie pytanie do MiSKi
  if (isTemplateButtonReply(m.text) && !m.media.length) {
    await supabase.from('whatsapp_messages').insert({
      message_sid: m.id,
      account_sid: m.phoneNumberId,
      from_number: from,
      to_number: to,
      body: m.text,
      direction: 'incoming',
      status: 'received',
      user_phone: from.replace('whatsapp:', ''),
      user_name: m.contactName,
      company_id: queued.companyId,
      company_name: queued.companyName,
      raw_payload: { provider: 'meta', template_button: true },
      processed: true,
    })
    if (!queued.sent) {
      await sendWhatsAppText({
        to: from,
        body: 'Усі повідомлення вже надіслано вище. Якщо є запитання, просто напишіть 🙂',
        companyId: queued.companyId,
      })
    }
    return
  }

  // Wiadomość głosowa: nagranie zamieniamy na tekst (w języku wersji) i dalej idzie przez router intencji.
  // Nagranie zapisujemy w prywatnym magazynie (voice_messages) – do przekazania księgowej i odsłuchu w aplikacji.
  const voice = m.media.filter(md => isVoiceMedia(md.mimeType, m.type))
  let voiceTranscribed = false
  const voiceUsage: VoiceUsage[] = []
  const voiceIds: string[] = []
  if (voice.length) {
    const parts: string[] = []
    // Najpierw nadawca i limit nagrań, dopiero potem pobranie pliku i model (audyt 360, SEC-08)
    const phone = from.replace('whatsapp:', '')
    const known = await isKnownPhone(phone)
    let overLimit = false
    for (const md of voice.slice(0, 3)) {
      if (!(await voiceAllowed(phone, known))) {
        overLimit = true
        break
      }
      const file = await metaDownloadMedia(md.id, known ? MAX_VOICE_BYTES : VOICE_LIMITS.guestMaxBytes).catch(
        () => null,
      )
      if (!file) continue
      const t = await transcribeVoice(file.buffer, file.contentType || md.mimeType)
      voiceUsage.push(t.usage)
      if (t.text) parts.push(t.text)
      const id = await saveVoiceRecording({
        buffer: file.buffer,
        mimeType: file.contentType || md.mimeType,
        source: 'whatsapp',
        language: VOICE_LOCALE.lang,
        transcript: t.text,
        phone: from.replace('whatsapp:', ''),
      }).catch(() => null)
      if (id) voiceIds.push(id)
    }
    if (!parts.length && !m.text.trim() && m.media.length === voice.length) {
      // Nic nie zrozumieliśmy: zapis (idempotencja) i prośba o ponowienie
      await supabase.from('whatsapp_messages').insert({
        message_sid: m.id,
        account_sid: m.phoneNumberId,
        from_number: from,
        to_number: to,
        body: overLimit
          ? '[голосове повідомлення – ліміт записів на сьогодні]'
          : '[голосове повідомлення – не вдалося розшифрувати]',
        direction: 'incoming',
        status: 'received',
        user_phone: from.replace('whatsapp:', ''),
        user_name: m.contactName,
        raw_payload: {
          provider: 'meta',
          voice: true,
          transcribed: false,
          ...(overLimit ? { voice_limit: true } : {}),
          voice_usage: voiceUsage,
          voice_ids: voiceIds,
        },
        processed: true,
      })
      if (!overLimit) await sendWhatsAppText({ to: from, body: VOICE_FAILED_TEXT })
      else if (await voiceLimitNoticeDue(phone)) await sendWhatsAppText({ to: from, body: VOICE_LIMIT_TEXT })
      return
    }
    m = {
      ...m,
      text: [m.text.trim(), ...parts].filter(Boolean).join('\n'),
      media: m.media.filter(md => !voice.includes(md)),
    }
    voiceTranscribed = parts.length > 0
  }

  const mediaFiles: IncomingMedia[] = []
  for (const [i, md] of m.media.slice(0, 10).entries()) {
    const item: IncomingMedia = {
      originalUrl: `meta-media:${md.id}`,
      storedUrl: `meta-media:${md.id}`,
      contentType: md.mimeType,
      fileName: md.fileName || `document-${i}`,
      bytes: null,
    }
    item.originalName = md.fileName || null
    try {
      const file = await metaFetchMedia(md.id, MAX_MEDIA_BYTES)
      if ('error' in file) {
        item.error = file.error
        console.error(`[whatsapp/meta-webhook] załącznik ${i} (${md.mimeType}): ${file.error} – ${file.detail}`)
      } else {
        const stored = await storeIncomingMedia({
          buffer: file.buffer,
          contentType: file.contentType,
          messageSid: m.id,
          index: i,
          originalName: md.fileName,
        })
        Object.assign(item, stored, { contentType: file.contentType, originalName: md.fileName || null })
      }
    } catch (e) {
      item.error = 'download'
      console.error(`[whatsapp/meta-webhook] załącznik ${i}: błąd zapisu`, (e as Error).message)
    }
    mediaFiles.push(item)
  }

  const result = await handleIncomingWhatsApp({
    from,
    to,
    body: m.text,
    messageSid: m.id,
    accountSid: m.phoneNumberId,
    mediaFiles,
    numMedia: m.media.length,
    rawPayload: {
      provider: 'meta',
      ...m,
      ...(voiceTranscribed ? { voice: true, transcribed: true, voice_usage: voiceUsage, voice_ids: voiceIds } : {}),
    },
    voice: voiceTranscribed ? { ids: voiceIds } : undefined,
    startTime,
  })

  const comp = result.company
  // Odpowiedź jest już zapisana w historii przez handleIncomingWhatsApp – tu tylko wysyłka
  if (result.reply) {
    const r = await deliverWhatsApp(from, { text: result.reply }, { replyToIncoming: true })
    if (!r.ok) console.error('[whatsapp/meta-webhook] wysyłka odpowiedzi:', r.error)
  }
  if (result.background) {
    // Wskaźnik pisania Meta gaśnie po ~25 s, a MiSKa potrafi liczyć dłużej – odnawiamy go do czasu odpowiedzi
    const typing = setInterval(() => void metaMarkRead(m.id, { typing: true }).catch(() => false), 20_000)
    try {
      const text = await result.background()
      clearInterval(typing)
      if (text)
        await sendWhatsAppText({
          to: from,
          body: text,
          companyId: comp?.id ?? null,
          companyName: comp?.name ?? null,
          userName: result.userName,
          action: result.action,
          topic: result.topic(),
        })
    } catch (e) {
      clearInterval(typing)
      console.error('[whatsapp/meta-webhook] praca w tle:', (e as Error).message)
      await sendWhatsAppText({
        to: from,
        body: 'Вибачте, не вдалося завершити. Спробуйте ще раз або напишіть «допомога».',
        companyId: comp?.id ?? null,
      })
    }
  }
}

/**
 * Wiadomość „SA …” od superadmina. Zwraca false, gdy numer nie należy do superadmina (wtedy zwykła ścieżka).
 * W historii WhatsApp zapisujemy tylko znacznik [SA] (identyfikator wiadomości zostaje – idempotencja),
 * pełne pytanie i odpowiedź są w logu rozmów MiSKa (panel superadmina).
 */
async function processSuperAdmin(
  m: MetaIncomingMessage,
  from: string,
  to: string,
  startTime: number,
): Promise<boolean> {
  const phone = from.replace('whatsapp:', '')
  const result = await handleSuperAdminWhatsApp({ phone, text: m.text, numMedia: m.media.length, startTime })
  if (!result) return false
  const supabase = createServiceRoleClient()
  await supabase
    .from('whatsapp_messages')
    .insert({
      message_sid: m.id,
      account_sid: m.phoneNumberId,
      from_number: from,
      to_number: to,
      body: SA_REDACTED_IN,
      num_media: m.media.length,
      direction: 'incoming',
      status: 'received',
      user_phone: phone,
      processed: true,
      processed_at: new Date().toISOString(),
    })
    .then(({ error }) => error && console.error('[whatsapp/meta-webhook] zapis SA:', error.code))
  const send = async (text: string) => {
    const r = await deliverWhatsApp(from, { text }, { replyToIncoming: true })
    if (!r.ok) return console.error('[whatsapp/meta-webhook] wysyłka SA:', r.error)
    await saveOutgoingWhatsApp({ sid: r.id, from: to, to: from, body: SA_REDACTED_OUT })
  }
  if (result.reply) await send(result.reply)
  if (result.background) {
    // Zamiast komunikatu „sprawdzam…” – przeczytane + „pisze…”, odnawiane do czasu odpowiedzi
    await metaMarkRead(m.id, { typing: true }).catch(() => false)
    const typing = setInterval(() => void metaMarkRead(m.id, { typing: true }).catch(() => false), 20_000)
    const text = await result.background().catch(() => null)
    clearInterval(typing)
    if (text) await send(text)
  }
  return true
}

/** Statusy wysłanych wiadomości (sent / delivered / read / failed) do historii. */
export async function saveStatuses(statuses: MetaStatus[]) {
  const supabase = createServiceRoleClient()
  for (const s of statuses) {
    if (!s.id || !s.status) continue
    // Status nie cofa się (powtórzony stary webhook „sent” nie nadpisze „read”)
    const keep = metaStatusesNotToOverwrite(s.status)
    let q = supabase
      .from('whatsapp_messages')
      .update({ status: s.status })
      .eq('message_sid', s.id)
      .eq('direction', 'outgoing')
    if (keep.length) q = q.or(`status.is.null,status.not.in.(${keep.join(',')})`)
    await q.then(({ error }) => error && console.error('[whatsapp/meta-webhook] status:', error.message))
    if (s.errors) console.warn('[whatsapp/meta-webhook] błąd dostarczenia', s.id, s.errors)
    // Statusy wiadomości firm do ich klientów (numer firmy albo od MiSK)
    await applyProviderStatus(s.id, s.status, s.errors, s.pricing).catch(() => undefined)
  }
}

/** Czy ta dostawa pierwsza zajęła wiadomość (true = przetwarzamy). Bez tabeli z migracji 332 – sprawdzenie jak dawniej. */
async function claimIncoming(
  supabase: ReturnType<typeof createServiceRoleClient>,
  msg: MetaIncomingMessage,
): Promise<boolean> {
  const messageId = msg.id
  // Zajęcie z kopią wiadomości (migracja 468): przerwaną obsługę cron wznowi z tej kopii; po obsłudze kopia znika
  let { data, error } = await supabase
    .from('whatsapp_webhook_claims')
    .upsert(
      { message_id: messageId, status: 'processing', payload: msg, attempts: 1 },
      { onConflict: 'message_id', ignoreDuplicates: true },
    )
    .select('message_id')
  if (error && /payload|status|attempts|schema cache/.test(error.message))
    ({ data, error } = await supabase
      .from('whatsapp_webhook_claims')
      .upsert({ message_id: messageId }, { onConflict: 'message_id', ignoreDuplicates: true })
      .select('message_id'))
  if (!error) {
    // Sprzątanie starych zajęć (Meta ponawia najwyżej przez kilka dni)
    if (Math.random() < 0.02)
      await supabase
        .from('whatsapp_webhook_claims')
        .delete()
        .lt('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
    return (data?.length ?? 0) > 0
  }
  // Tylko baza bez tabeli zajęć sprawdza historię; chwilowa awaria = wiadomość niezajęta, webhook ma wrócić
  if (!isMissingTable(error)) throw new Error(error.message)
  const { data: dup } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('message_sid', messageId)
    .eq('direction', 'incoming')
    .limit(1)
  return !(dup && dup.length > 0)
}

async function markClaimDone(messageId: string) {
  const { error } = await createServiceRoleClient()
    .from('whatsapp_webhook_claims')
    .update({ status: 'done', payload: null, updated_at: new Date().toISOString() })
    .eq('message_id', messageId)
  if (error && !/payload|status|updated_at|schema cache/.test(error.message))
    console.error('[whatsapp/meta-webhook] zajęcie – koniec obsługi:', error.message)
}

/** Co napisać o wiadomości, której obsługa się przerwała (treść skrócona, żeby było wiadomo, o którą chodzi). */
export function interruptedText(m: Pick<MetaIncomingMessage, 'text' | 'media' | 'type'>): string {
  const text = m.text.trim().replace(/\s+/g, ' ')
  const which = text
    ? `повідомлення «${text.length > 60 ? `${text.slice(0, 60)}…` : text}»`
    : m.media.some(md => isVoiceMedia(md.mimeType, m.type))
      ? 'голосового повідомлення'
      : 'надісланого файлу'
  return `Вибачте, обробка вашого ${which} перервалася, і я не впевнена, що все збереглося. Перевірте це в MiSK або надішліть ще раз.`
}

/**
 * Wznawiana wiadomość jest już w historii, więc obsługa zginęła w trakcie. Zwraca true, gdy nie ma czego powtarzać.
 * Nieudana wysyłka rzuca błąd: zajęcie zostaje „processing” i cron spróbuje jeszcze raz (najwyżej WA_MAX_ATTEMPTS).
 */
async function tellInterrupted(
  supabase: ReturnType<typeof createServiceRoleClient>,
  m: MetaIncomingMessage,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('id, processed, company_id, company_name, user_name')
    .eq('message_sid', m.id)
    .eq('direction', 'incoming')
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return false
  if (data.processed) return true
  const sent = await sendWhatsAppText({
    to: fromMetaWaId(m.from),
    body: interruptedText(m),
    companyId: data.company_id,
    companyName: data.company_name,
    userName: data.user_name,
  })
  if (!sent.ok) throw new Error(sent.error)
  await supabase.from('whatsapp_messages').update({ processed: true }).eq('id', data.id)
  return true
}

/** Obsługa przerwana dawniej niż tyle (limit funkcji 120 s + zapas) jest wznawiana. */
const WA_RESUME_AFTER_MS = 5 * 60_000
const WA_MAX_ATTEMPTS = 3

/**
 * Cron (audyt architektury 20.12.2026 A-08): wiadomości WhatsApp, których obsługa przerwała się po odpowiedzi 200
 * (funkcja ubita w trakcie odczytu dokumentu albo odpowiedzi MiSKi), są obsługiwane ponownie – najwyżej 3 próby.
 * Gdy wiadomość jest już w historii, praca nie jest powtarzana – osoba dostaje informację, że obsługa się przerwała.
 */
export async function resumeStuckWhatsApp(deadline: number, now = Date.now()) {
  const supabase = createServiceRoleClient()
  const out = { resumed: 0, gaveUp: 0 }
  const { data, error } = await supabase
    .from('whatsapp_webhook_claims')
    .select('message_id, payload, attempts, updated_at')
    .eq('status', 'processing')
    .lt('updated_at', new Date(now - WA_RESUME_AFTER_MS).toISOString())
    .gt('created_at', new Date(now - 86_400_000).toISOString())
    .order('created_at')
    .limit(20)
  if (error) {
    if (/status|payload|updated_at|schema cache/.test(error.message)) return { ...out, skipped: 'brak migracji 468' }
    throw new Error(`WhatsApp – wznawianie: ${error.message}`)
  }
  for (const c of data ?? []) {
    if (Date.now() > deadline) break
    const attempts = Number(c.attempts ?? 0)
    if (attempts >= WA_MAX_ATTEMPTS || !c.payload) {
      await supabase
        .from('whatsapp_webhook_claims')
        .update({ status: 'failed', payload: null, updated_at: new Date().toISOString() })
        .eq('message_id', c.message_id)
        .eq('status', 'processing')
      console.error('[whatsapp/meta-webhook] obsługa wiadomości nie powiodła się po próbach:', c.message_id)
      out.gaveUp++
      continue
    }
    // Warunkowe przejęcie: równoległy cron nie wznowi tej samej wiadomości drugi raz
    const { data: took } = await supabase
      .from('whatsapp_webhook_claims')
      .update({ attempts: attempts + 1, updated_at: new Date().toISOString() })
      .eq('message_id', c.message_id)
      .eq('status', 'processing')
      .eq('attempts', attempts)
      .select('message_id')
    if (!took?.length) continue
    await processMessage(c.payload as MetaIncomingMessage, { resume: true }).catch(e =>
      console.error('[whatsapp/meta-webhook] wznowienie:', c.message_id, (e as Error).message),
    )
    out.resumed++
  }
  return out
}
