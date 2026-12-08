import { sendEmail, textToHtml } from '@/lib/email/send'
import { isDemoCompany } from '@/lib/demo/guard'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { phoneDigits, smsLink, whatsappLink } from '@/lib/przechowalnia/core'
import type { Channel } from './core'

/**
 * Wysyłka wiadomości do klienta firmy – ten sam kształt co sendCustomerMessage z warstwy komunikacji firm z klientami
 * (lib/client-comm/send.ts, zadanie 28A). Do czasu jej wdrożenia:
 *  - e-mail: od razu (Resend),
 *  - SMS: automatycznie, gdy na serwerze jest SMSAPI_TOKEN; inaczej link „sms:” do wysłania z telefonu firmy,
 *  - WhatsApp: link wa.me z gotową treścią (Meta nie pozwala pisać pierwszym poza szablonami i oknem 24 h).
 * Po wdrożeniu 28A ta funkcja tylko przekazuje wywołanie dalej (nadawca właściwej firmy, okno 24 h, szablony, historia).
 */
export interface CustomerMessageInput {
  companyId: string
  to: { phone?: string | null; email?: string | null; name?: string | null; contractorKey?: string | null }
  channel?: Channel
  text: string
  subject?: string
  link?: { label: string; url: string }
  purpose: 'booking'
  dedupeKey?: string
  refType?: 'booking_appointment' | 'booking_offer'
  refId?: string
  waTemplate?: { key: 'booking_offer' | 'booking_reminder' | 'booking_slot_freed' | 'booking_confirmed'; params: string[] }
}

export interface CustomerMessageResult {
  status: 'sent' | 'manual' | 'failed' | 'duplicate' | 'pending_approval'
  channel: Channel
  manualLink?: string
  messageId?: string
  error?: string
}

const smsConfigured = () => !!process.env.SMSAPI_TOKEN

async function sendSms(to: string, message: string): Promise<string | null> {
  const body = new URLSearchParams({ to, message, format: 'json', encoding: 'utf-8' })
  if (process.env.SMSAPI_FROM) body.set('from', process.env.SMSAPI_FROM)
  try {
    const res = await fetch(process.env.SMSAPI_URL || COUNTRY.smsApiUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SMSAPI_TOKEN}` },
      body,
      signal: AbortSignal.timeout(15_000),
    })
    const json = (await res.json().catch(() => ({}))) as { error?: number; message?: string }
    return !res.ok || json.error ? `SMS: ${json.message ?? res.status}` : null
  } catch (e) {
    return `SMS: ${(e as Error).message}`
  }
}

/** Kanał, gdy nie wybrano: WhatsApp → SMS przy telefonie, e-mail gdy nie ma telefonu. */
export function pickChannel(to: CustomerMessageInput['to'], wanted?: Channel | null): Channel | null {
  if (wanted === 'email' && to.email) return 'email'
  if ((wanted === 'sms' || wanted === 'whatsapp') && phoneDigits(to.phone)) return wanted
  if (phoneDigits(to.phone)) return 'whatsapp'
  return to.email ? 'email' : null
}

export async function sendCustomerMessage(input: CustomerMessageInput): Promise<CustomerMessageResult> {
  const channel = pickChannel(input.to, input.channel)
  if (!channel) return { status: 'failed', channel: input.channel ?? 'sms', error: 'no_contact' }
  const text = input.link && channel !== 'email' ? `${input.text}\n${input.link.url}` : input.text
  if (channel === 'email') {
    const r = await sendEmail({ to: [input.to.email!], subject: input.subject ?? '', html: textToHtml(input.text, input.link), text })
    return 'error' in r ? { status: 'failed', channel, error: r.error } : { status: 'sent', channel, messageId: r.id }
  }
  const digits = phoneDigits(input.to.phone)!
  if (channel === 'sms' && smsConfigured() && !(await isDemoCompany(input.companyId))) {
    const err = await sendSms(digits, text)
    if (!err) return { status: 'sent', channel }
  }
  const manualLink = (channel === 'whatsapp' ? whatsappLink(digits, text) : smsLink(digits, text)) ?? undefined
  return { status: 'manual', channel, manualLink }
}
