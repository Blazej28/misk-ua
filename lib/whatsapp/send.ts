import { anyDemoPhone, DEMO_BLOCKED_MESSAGE, isDemoCompany, isDemoRequest } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { WhatsAppCategory } from '@/lib/billing/usage'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { metaConfigured, metaFromNumber, metaSendMedia, metaSendTemplate, metaSendText } from './meta'
import {
  greetingName,
  renderTemplateBody,
  WA_TEMPLATE_LANGUAGE,
  WA_TEMPLATES,
  type WaTemplateDef,
  type WaTemplateKey,
} from './templates'

/** Numer nadawcy (whatsapp:+…). */
export function whatsappFrom(): string | null {
  return metaConfigured() ? metaFromNumber() : null
}

/** Czy da się wysłać WhatsApp (Meta Cloud API skonfigurowane). */
export function whatsappConfigured(): boolean {
  return metaConfigured()
}

/**
 * Jedyne miejsce wysyłki tekstu i plików przez Meta API poza szablonami (przegląd architektury F-20).
 * Blokada demo (sesja demo, firma demo, numer konta demo) dla każdej wysyłki z wyjątkiem odpowiedzi na wiadomość,
 * która właśnie przyszła (`replyToIncoming` – webhook: osoba sama napisała na ten numer).
 * Nie zapisuje historii – robi to wywołujący (saveOutgoingWhatsApp albo własny zapis z rozmową).
 */
export async function deliverWhatsApp(
  to: string,
  content: { text: string } | { mediaUrl: string; caption?: string; fileName?: string; image?: boolean },
  opts: { companyId?: string | null; replyToIncoming?: boolean } = {},
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const toWa = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
  if (
    !opts.replyToIncoming &&
    ((await isDemoRequest()) || (await isDemoCompany(opts.companyId)) || (await anyDemoPhone([toWa])))
  ) {
    return { ok: false, error: DEMO_BLOCKED_MESSAGE }
  }
  return 'text' in content
    ? metaSendText(toWa, content.text.slice(0, 4096))
    : metaSendMedia(toWa, content.mediaUrl, {
        caption: content.caption,
        fileName: content.fileName,
        image: content.image,
      })
}

/** Zapis wiadomości wychodzącej w historii i liczniku zużycia firmy. */
export async function saveOutgoingWhatsApp(m: {
  sid: string
  from: string
  to: string
  body: string
  status?: string | null
  mediaUrl?: string | null
  companyId?: string | null
  companyName?: string | null
  userName?: string | null
  /** Klucz akcji systemu (przekazanie pliku, zapis dokumentu…), która wysłała tę wiadomość – MiSKa AI widzi ją w historii jako wykonaną */
  action?: string | null
  /** Płatny szablon Meta (powiadomienie / marketing) – liczony w cenniku osobno od wiadomości w rozmowie */
  category?: WhatsAppCategory | null
  /** Nazwa szablonu Meta, jeśli wiadomość poszła jako szablon */
  template?: string | null
  /** Temat rozmowy (MiSKa): program / inne / nieodpowiednie są ukryte przed księgową w Centrum AI */
  topic?: string | null
}) {
  const payload = {
    ...(m.action ? { source: 'action', action: m.action } : {}),
    ...(m.category ? { wa_category: m.category } : {}),
    ...(m.template ? { template: m.template } : {}),
  }
  await createServiceRoleClient()
    .from('whatsapp_messages')
    .insert({
      message_sid: m.sid,
      from_number: m.from,
      to_number: m.to,
      body: m.body,
      media_url: m.mediaUrl ?? null,
      direction: 'outgoing',
      status: m.status || 'sent',
      user_phone: m.to.replace('whatsapp:', ''),
      user_name: m.userName ?? null,
      company_id: m.companyId ?? null,
      company_name: m.companyName ?? null,
      ...(Object.keys(payload).length ? { raw_payload: payload } : {}),
      ...(m.topic ? { topic: m.topic } : {}),
      processed: true,
    })
    .then(({ error }) => error && console.error('[whatsapp/send] zapis wiadomości:', error.message))
}

/**
 * Wysyła wiadomość WhatsApp przez Meta Cloud API (poza odpowiedzią na webhook, np. wynik odczytu dokumentu)
 * i zapisuje ją jako wychodzącą, żeby była w historii i w liczniku zużycia firmy.
 * Swobodny tekst działa tylko w 24 h od ostatniej wiadomości klienta (zasada Meta).
 */
export async function sendWhatsAppText(opts: {
  to: string
  body: string
  companyId?: string | null
  companyName?: string | null
  userName?: string | null
  action?: string | null
  topic?: string | null
}): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  const to = opts.to.startsWith('whatsapp:') ? opts.to : `whatsapp:${opts.to}`
  const body = opts.body.slice(0, 4096)
  const r = await deliverWhatsApp(to, { text: body }, { companyId: opts.companyId })
  if (!r.ok) {
    console.error('[whatsapp/send] błąd Meta:', r.error)
    return r
  }
  await saveOutgoingWhatsApp({
    sid: r.id,
    from: metaFromNumber(),
    to,
    body,
    companyId: opts.companyId,
    companyName: opts.companyName,
    userName: opts.userName,
    action: opts.action,
    topic: opts.topic,
  })
  return { ok: true, sid: r.id }
}

/** Czy klient pisał w ciągu ostatnich 24 h (wtedy wolno wysłać mu zwykły tekst). */
export async function sessionOpen(phone: string): Promise<boolean> {
  const since = new Date(Date.now() - 23.5 * 3600_000).toISOString()
  const wa = phone.startsWith('whatsapp:') ? phone : `whatsapp:${phone}`
  const { data } = await createServiceRoleClient()
    .from('whatsapp_messages')
    .select('id')
    .eq('from_number', wa)
    .eq('direction', 'incoming')
    .gte('created_at', since)
    .limit(1)
  return !!data && data.length > 0
}

/** Błąd Meta „poza oknem 24 h” (131047 / re-engagement). */
export function isOutsideWindowError(error: string): boolean {
  return /131047|re-?engagement|24 ?hours|more than 24/i.test(error)
}

function waNumber(phone: string): string {
  return phone.startsWith('whatsapp:') ? phone : `whatsapp:${phone}`
}

function phoneKeys(phone: string): string[] {
  const p = normalizePhone(phone)
  return p ? phoneVariants(p) : [phone.replace(/^whatsapp:/, '')]
}

/**
 * Wysyła tekst, a gdy osoba nie pisała w ciągu 24 h: treść trafia do kolejki, a do osoby idzie zatwierdzony
 * szablon („w MiSKa czeka na Ciebie wiadomość…”). Gdy odpisze albo kliknie przycisk, okno 24 h się otwiera
 * i flushQueuedWhatsApp wysyła czekające wiadomości.
 */
export async function sendOrQueueWhatsApp(opts: {
  to: string
  body: string
  companyId?: string | null
  companyName?: string | null
  userName?: string | null
  action?: string | null
  /** Od kogo wiadomość, do szablonu „masz wiadomość” (np. „Twojej księgowej”) */
  senderLabel?: string
  /** Szablon poza oknem 24 h; domyślnie „masz wiadomość” */
  template?: WaTemplateKey
}): Promise<{ ok: true; sid: string | null; queued: boolean } | { ok: false; error: string; queued: boolean }> {
  if ((await isDemoRequest()) || (await isDemoCompany(opts.companyId)) || (await anyDemoPhone([opts.to]))) {
    return { ok: false, error: DEMO_BLOCKED_MESSAGE, queued: false }
  }
  const to = waNumber(opts.to)
  if (await sessionOpen(to)) {
    const r = await sendWhatsAppText(opts)
    if (r.ok) return { ok: true, sid: r.sid, queued: false }
    if (!isOutsideWindowError(r.error)) return { ...r, queued: false }
  }

  const supabase = createServiceRoleClient()
  const userPhone = to.replace('whatsapp:', '')
  const { error: qErr } = await supabase.from('whatsapp_messages').insert({
    message_sid: null,
    from_number: metaFromNumber(),
    to_number: to,
    body: opts.body.slice(0, 4096),
    direction: 'outgoing',
    status: 'queued',
    user_phone: userPhone,
    user_name: opts.userName ?? null,
    company_id: opts.companyId ?? null,
    company_name: opts.companyName ?? null,
    raw_payload: {
      queued: true,
      template_key: opts.template ?? 'waiting',
      ...(opts.senderLabel ? { sender_label: opts.senderLabel } : {}),
      ...(opts.action ? { source: 'action', action: opts.action } : {}),
    },
    processed: true,
  })
  if (qErr) return { ok: false, error: `Nie udało się zapisać wiadomości w kolejce: ${qErr.message}`, queued: false }

  // Jeden szablon na dobę wystarczy: kolejne wiadomości dołączą do kolejki
  const since = new Date(Date.now() - 23 * 3600_000).toISOString()
  const { data: recent } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('direction', 'outgoing')
    .in('user_phone', phoneKeys(to))
    .not('raw_payload->>template', 'is', null)
    .gte('created_at', since)
    .limit(1)
  if (recent && recent.length) return { ok: true, sid: null, queued: true }

  const r = await sendQueueTemplate(to, opts)
  if (!r.ok) return { ok: false, error: r.error, queued: true }
  return { ok: true, sid: r.sid, queued: true }
}

/** Wysyła szablon „masz wiadomość” / „mamy odpowiedź” i zapisuje go w historii. */
async function sendQueueTemplate(
  to: string,
  opts: {
    template?: WaTemplateKey
    userName?: string | null
    senderLabel?: string
    companyId?: string | null
    companyName?: string | null
  },
): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  const def: WaTemplateDef = WA_TEMPLATES[opts.template ?? 'waiting']
  const name = greetingName(opts.userName)
  const params = def.example.length === 1 ? [name] : [name, opts.senderLabel ?? 'MiSKi']
  const r = await metaSendTemplate(to, def.name, WA_TEMPLATE_LANGUAGE, params)
  if (!r.ok) {
    console.error(`[whatsapp/send] szablon ${def.name}:`, r.error)
    return { ok: false, error: r.error }
  }
  await saveOutgoingWhatsApp({
    sid: r.id,
    from: metaFromNumber(),
    to,
    body: renderTemplateBody(def, params),
    companyId: opts.companyId,
    companyName: opts.companyName,
    userName: opts.userName,
    category: 'utility',
    template: def.name,
  })
  return { ok: true, sid: r.id }
}

/**
 * Ponawia powiadomienie dla osób z wiadomościami w kolejce, którym szablon jeszcze nie wyszedł
 * (np. czekał na zatwierdzenie przez Meta). Najwyżej jeden szablon na 23 h na numer.
 */
export async function retryQueuedTemplates(): Promise<{ phones: number; sent: number; errors: string[] }> {
  const supabase = createServiceRoleClient()
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()
  const { data: rows } = await supabase
    .from('whatsapp_messages')
    .select('to_number, user_phone, user_name, company_id, company_name, raw_payload, created_at')
    .eq('direction', 'outgoing')
    .eq('status', 'queued')
    .gte('created_at', weekAgo)
    .order('created_at', { ascending: true })
    .limit(200)
  const byPhone = new Map<string, NonNullable<typeof rows>[number]>()
  for (const r of rows ?? []) if (r.to_number && !byPhone.has(r.to_number)) byPhone.set(r.to_number, r)
  const since = new Date(Date.now() - 23 * 3600_000).toISOString()
  let sent = 0
  const errors: string[] = []
  // Szablony, których nie ma w Meta: pozostałe wychodzą dalej
  const missing = new Set<WaTemplateKey>()
  for (const [to, row] of byPhone) {
    const raw = (row.raw_payload ?? {}) as { template_key?: string; sender_label?: string }
    const key = (raw.template_key && raw.template_key in WA_TEMPLATES ? raw.template_key : 'waiting') as WaTemplateKey
    if (missing.has(key)) continue
    const { data: recent } = await supabase
      .from('whatsapp_messages')
      .select('id')
      .eq('direction', 'outgoing')
      .in('user_phone', phoneKeys(to))
      .not('raw_payload->>template', 'is', null)
      .gte('created_at', since)
      .limit(1)
    if (recent && recent.length) continue
    const r = await sendQueueTemplate(to, {
      template: key,
      userName: row.user_name,
      senderLabel: raw.sender_label,
      companyId: row.company_id,
      companyName: row.company_name,
    })
    if (r.ok) sent++
    else {
      errors.push(r.error)
      // Szablonu nie ma w Meta: kolejne numery z tym szablonem dostaną ten sam błąd (zgłoszenie: /nimda/whatsapp-koszty)
      if (/132001/.test(r.error)) missing.add(key)
    }
  }
  return { phones: byPhone.size, sent, errors }
}

/** Wysyła wiadomości czekające w kolejce (po odpowiedzi osoby okno 24 h jest otwarte). Zwraca liczbę wysłanych. */
export async function flushQueuedWhatsApp(
  phone: string,
): Promise<{ sent: number; companyId: string | null; companyName: string | null }> {
  const supabase = createServiceRoleClient()
  const { data: rows } = await supabase
    .from('whatsapp_messages')
    .select('id, to_number, body, company_id, company_name, raw_payload')
    .eq('direction', 'outgoing')
    .eq('status', 'queued')
    .in('user_phone', phoneKeys(phone))
    .order('created_at', { ascending: true })
    .limit(20)
  let sent = 0
  for (const row of rows ?? []) {
    // Zajmujemy wiadomość przed wysłaniem (queued → sending): dwie równoległe wiadomości od tej osoby
    // nie wyślą tej samej wiadomości z kolejki dwa razy (M1 z przeglądu)
    const { data: claimed } = await supabase
      .from('whatsapp_messages')
      .update({ status: 'sending', updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'queued')
      .select('id')
    if (!claimed?.length) continue
    const r = await metaSendText(waNumber(phone), row.body ?? '')
    if (!r.ok) {
      console.error('[whatsapp/send] kolejka:', r.error)
      await supabase.from('whatsapp_messages').update({ status: 'queued' }).eq('id', row.id).eq('status', 'sending')
      break
    }
    await supabase
      .from('whatsapp_messages')
      .update({
        status: 'sent',
        message_sid: r.id,
        raw_payload: { ...((row.raw_payload as object) ?? {}), queued: false, from_queue: true },
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)
    sent++
  }
  const last = rows?.[rows.length - 1]
  return { sent, companyId: last?.company_id ?? null, companyName: last?.company_name ?? null }
}
