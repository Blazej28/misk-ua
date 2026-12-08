import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { handleIncomingWhatsApp, storeIncomingMedia, type IncomingMedia } from '@/lib/whatsapp/incoming'
import { flushQueuedWhatsApp, saveOutgoingWhatsApp, sendWhatsAppText } from '@/lib/whatsapp/send'
import { isTemplateButtonReply } from '@/lib/whatsapp/templates'
import { isVoiceMedia, MAX_VOICE_BYTES, transcribeVoice, VOICE_FAILED_TEXT, type VoiceUsage } from '@/lib/whatsapp/voice'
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
  metaSendText,
  parseMetaWebhook,
  verifyMetaChallenge,
  type MetaIncomingMessage,
} from '@/lib/whatsapp/meta'

// Odczyt dokumentu przez AI i MiSKA działają po odpowiedzi (after) – potrzebują więcej czasu
export const maxDuration = 120

/** Weryfikacja adresu webhooka w panelu Meta (hub.challenge). */
export async function GET(request: NextRequest) {
  const challenge = verifyMetaChallenge(new URL(request.url).searchParams)
  if (challenge === null) return new NextResponse('Forbidden', { status: 403 })
  return new NextResponse(challenge, { headers: { 'Content-Type': 'text/plain' } })
}

/**
 * Webhook Meta Cloud API: wiadomości od użytkowników i statusy wysłanych.
 * Meta oczekuje szybkiego 200 – całą pracę robimy po odpowiedzi (after).
 */
export async function POST(request: NextRequest) {
  const raw = await request.text()
  if (!isValidMetaSignature(raw, request.headers.get('x-hub-signature-256'))) {
    console.warn('[whatsapp/meta-webhook] odrzucono żądanie bez ważnego podpisu Meta')
    return new NextResponse('Forbidden', { status: 403 })
  }
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return new NextResponse('Bad Request', { status: 400 })
  }
  const { messages, statuses } = parseMetaWebhook(payload)

  after(async () => {
    for (const m of messages) {
      try {
        await processMessage(m)
      } catch (e) {
        console.error('[whatsapp/meta-webhook] wiadomość:', (e as Error).message)
      }
    }
    if (statuses.length) await saveStatuses(statuses)
  })

  return NextResponse.json({ ok: true })
}

async function processMessage(msg: MetaIncomingMessage) {
  let m = msg
  const startTime = Date.now()
  const supabase = createServiceRoleClient()
  if (!m.id || !m.from) return

  // Wiadomość klienta na numer FIRMY (nie MiSKI): tylko do historii klienta tej firmy, nigdy do MiSKI AI ani księgowej
  const toCompany = await routeMetaToCompany(m).catch(e => {
    console.error('[whatsapp/meta-webhook] numer firmy:', (e as Error).message)
    // Błąd bazy: wiadomości na inny numer niż MiSKI nie oddajemy MiSKI (mogłaby to być wiadomość klienta firmy)
    return !!m.phoneNumberId && !!process.env.META_WA_PHONE_NUMBER_ID && m.phoneNumberId !== process.env.META_WA_PHONE_NUMBER_ID
  })
  if (toCompany) return

  // Idempotencja: Meta ponawia webhook, gdy nie dostanie 200 – tej samej wiadomości nie przetwarzamy drugi raz
  const { data: dup } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('message_sid', m.id)
    .eq('direction', 'incoming')
    .limit(1)
  if (dup && dup.length > 0) return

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
  // Kliknięcie przycisku z szablonu („Pokaż wiadomość”) to prośba o te wiadomości, nie pytanie do MiSKI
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
      await sendWhatsAppText({ to: from, body: 'Wszystkie wiadomości są już wysłane powyżej. Jeśli masz pytanie, po prostu napisz 🙂', companyId: queued.companyId })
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
    for (const md of voice.slice(0, 3)) {
      const file = await metaDownloadMedia(md.id, MAX_VOICE_BYTES).catch(() => null)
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
        body: '[wiadomość głosowa – nie udało się przepisać]',
        direction: 'incoming',
        status: 'received',
        user_phone: from.replace('whatsapp:', ''),
        user_name: m.contactName,
        raw_payload: { provider: 'meta', voice: true, transcribed: false, voice_usage: voiceUsage, voice_ids: voiceIds },
        processed: true,
      })
      await sendWhatsAppText({ to: from, body: VOICE_FAILED_TEXT })
      return
    }
    m = { ...m, text: [m.text.trim(), ...parts].filter(Boolean).join('\n'), media: m.media.filter(md => !voice.includes(md)) }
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
        const stored = await storeIncomingMedia({ buffer: file.buffer, contentType: file.contentType, messageSid: m.id, index: i, originalName: md.fileName })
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
    rawPayload: { provider: 'meta', ...m, ...(voiceTranscribed ? { voice: true, transcribed: true, voice_usage: voiceUsage, voice_ids: voiceIds } : {}) },
    voice: voiceTranscribed ? { ids: voiceIds } : undefined,
    startTime,
  })

  const comp = result.company
  // Odpowiedź jest już zapisana w historii przez handleIncomingWhatsApp – tu tylko wysyłka
  if (result.reply) {
    const r = await metaSendText(from, result.reply)
    if (!r.ok) console.error('[whatsapp/meta-webhook] wysyłka odpowiedzi:', r.error)
  }
  if (result.background) {
    // Wskaźnik pisania Meta gaśnie po ~25 s, a MiSKA potrafi liczyć dłużej – odnawiamy go do czasu odpowiedzi
    const typing = setInterval(() => void metaMarkRead(m.id, { typing: true }).catch(() => false), 20_000)
    try {
      const text = await result.background()
      clearInterval(typing)
      if (text) await sendWhatsAppText({ to: from, body: text, companyId: comp?.id ?? null, companyName: comp?.name ?? null, userName: result.userName, action: result.action, topic: result.topic() })
    } catch (e) {
      clearInterval(typing)
      console.error('[whatsapp/meta-webhook] praca w tle:', (e as Error).message)
      await sendWhatsAppText({ to: from, body: 'Przepraszam, nie udało się dokończyć. Spróbuj ponownie albo napisz „pomoc”.', companyId: comp?.id ?? null })
    }
  }
}

/**
 * Wiadomość „SA …” od superadmina. Zwraca false, gdy numer nie należy do superadmina (wtedy zwykła ścieżka).
 * W historii WhatsApp zapisujemy tylko znacznik [SA] (identyfikator wiadomości zostaje – idempotencja),
 * pełne pytanie i odpowiedź są w logu rozmów MiSKA (panel superadmina).
 */
async function processSuperAdmin(m: MetaIncomingMessage, from: string, to: string, startTime: number): Promise<boolean> {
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
    const r = await metaSendText(from, text.slice(0, 4096))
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
async function saveStatuses(statuses: { id: string; status: string; errors: string | null }[]) {
  const supabase = createServiceRoleClient()
  for (const s of statuses) {
    if (!s.id || !s.status) continue
    await supabase
      .from('whatsapp_messages')
      .update({ status: s.status })
      .eq('message_sid', s.id)
      .eq('direction', 'outgoing')
      .then(({ error }) => error && console.error('[whatsapp/meta-webhook] status:', error.message))
    if (s.errors) console.warn('[whatsapp/meta-webhook] błąd dostarczenia', s.id, s.errors)
    // Statusy wiadomości firm do ich klientów (numer firmy albo od MiSK)
    await applyProviderStatus(s.id, s.status, s.errors).catch(() => undefined)
  }
}
