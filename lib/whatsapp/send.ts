import { anyDemoPhone, DEMO_BLOCKED_MESSAGE, isDemoCompany, isDemoRequest } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { WhatsAppCategory } from '@/lib/billing/usage'
import { metaConfigured, metaFromNumber, metaSendText } from './meta'

/** Numer nadawcy (whatsapp:+…). */
export function whatsappFrom(): string | null {
  return metaConfigured() ? metaFromNumber() : null
}

/** Czy da się wysłać WhatsApp (Meta Cloud API skonfigurowane). */
export function whatsappConfigured(): boolean {
  return metaConfigured()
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
  /** Klucz akcji systemu (przekazanie pliku, zapis dokumentu…), która wysłała tę wiadomość – MiSKA AI widzi ją w historii jako wykonaną */
  action?: string | null
  /** Płatny szablon Meta (powiadomienie / marketing) – liczony w cenniku osobno od wiadomości w rozmowie */
  category?: WhatsAppCategory | null
}) {
  const payload = {
    ...(m.action ? { source: 'action', action: m.action } : {}),
    ...(m.category ? { wa_category: m.category } : {}),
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
}): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  if ((await isDemoRequest()) || (await isDemoCompany(opts.companyId)) || (await anyDemoPhone([opts.to]))) {
    return { ok: false, error: DEMO_BLOCKED_MESSAGE }
  }
  const to = opts.to.startsWith('whatsapp:') ? opts.to : `whatsapp:${opts.to}`
  const body = opts.body.slice(0, 4096)
  const r = await metaSendText(to, body)
  if (!r.ok) {
    console.error('[whatsapp/send] błąd Meta:', r.error)
    return r
  }
  await saveOutgoingWhatsApp({ sid: r.id, from: metaFromNumber(), to, body, companyId: opts.companyId, companyName: opts.companyName, userName: opts.userName, action: opts.action })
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
