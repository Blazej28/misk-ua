import twilio from 'twilio'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Wysyłka wiadomości WhatsApp z serwera (np. odpowiedź po odczycie AI, który trwa dłużej niż odpowiedź webhooka).
 * Zapisuje wiadomość w historii rozmowy i liczniku zużycia firmy. Nigdy nie rzuca.
 */
export async function sendWhatsAppFromServer(m: {
  to: string
  body: string
  companyId: string | null
  companyName?: string | null
  userName?: string | null
}): Promise<boolean> {
  const sid = process.env.TWILIO_ACCOUNT_SID
  const token = process.env.TWILIO_AUTH_TOKEN
  const from = process.env.TWILIO_WHATSAPP_NUMBER
  if (!sid || !token || !from) {
    console.warn('[whatsapp/server-send] brak konfiguracji Twilio')
    return false
  }
  const toWa = m.to.startsWith('whatsapp:') ? m.to : `whatsapp:${m.to}`
  const fromWa = from.startsWith('whatsapp:') ? from : `whatsapp:${from}`
  try {
    const res = await twilio(sid, token).messages.create({ from: fromWa, to: toWa, body: m.body })
    await createServiceRoleClient().from('whatsapp_messages').insert({
      message_sid: res.sid,
      from_number: fromWa,
      to_number: toWa,
      body: m.body,
      direction: 'outgoing',
      status: res.status || 'sent',
      user_phone: toWa.replace('whatsapp:', ''),
      user_name: m.userName ?? null,
      company_id: m.companyId,
      company_name: m.companyName ?? null,
      processed: true,
    })
    return true
  } catch (e) {
    console.error('[whatsapp/server-send] błąd wysyłki', e instanceof Error ? e.message : e)
    return false
  }
}
