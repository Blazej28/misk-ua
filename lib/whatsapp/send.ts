import twilio from 'twilio'
import { anyDemoPhone, DEMO_BLOCKED_MESSAGE, isDemoCompany, isDemoRequest } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'

/** Numer nadawcy z konfiguracji (whatsapp:+…). */
export function whatsappFrom(): string | null {
  const n = process.env.TWILIO_WHATSAPP_NUMBER
  if (!n) return null
  return n.startsWith('whatsapp:') ? n : `whatsapp:${n}`
}

export function twilioConfigured(): boolean {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && whatsappFrom())
}

/**
 * Wysyła wiadomość WhatsApp przez Twilio (poza odpowiedzią na webhook, np. wynik odczytu dokumentu)
 * i zapisuje ją jako wychodzącą, żeby była w historii i w liczniku zużycia firmy.
 * Swobodny tekst działa tylko w 24 h od ostatniej wiadomości klienta (zasada Meta).
 */
export async function sendWhatsAppText(opts: {
  to: string
  body: string
  companyId?: string | null
  companyName?: string | null
  userName?: string | null
}): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  if ((await isDemoRequest()) || (await isDemoCompany(opts.companyId)) || (await anyDemoPhone([opts.to]))) {
    return { ok: false, error: DEMO_BLOCKED_MESSAGE }
  }
  const from = whatsappFrom()
  const sid = process.env.TWILIO_ACCOUNT_SID
  const token = process.env.TWILIO_AUTH_TOKEN
  if (!from || !sid || !token) return { ok: false, error: 'Twilio nie jest skonfigurowane' }
  const to = opts.to.startsWith('whatsapp:') ? opts.to : `whatsapp:${opts.to}`
  const body = opts.body.slice(0, 1500)
  try {
    const msg = await twilio(sid, token).messages.create({ from, to, body })
    await createServiceRoleClient()
      .from('whatsapp_messages')
      .insert({
        message_sid: msg.sid,
        from_number: from,
        to_number: to,
        body,
        direction: 'outgoing',
        status: msg.status || 'sent',
        user_phone: to.replace('whatsapp:', ''),
        user_name: opts.userName ?? null,
        company_id: opts.companyId ?? null,
        company_name: opts.companyName ?? null,
        processed: true,
      })
      .then(({ error }) => error && console.error('[whatsapp/send] zapis wiadomości:', error.message))
    return { ok: true, sid: msg.sid }
  } catch (e) {
    console.error('[whatsapp/send] błąd Twilio:', (e as Error).message)
    return { ok: false, error: (e as Error).message }
  }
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
