import { sendCustomerMessage as sendViaClientComm } from '@/lib/client-comm/send'
import type { Channel } from './core'

/**
 * Wysyłka wiadomości do klienta firmy przez wspólną warstwę komunikacji firm z klientami (lib/client-comm/send.ts, 28A):
 * nadawca tej firmy (nigdy numer MiSKi), okno 24 h WhatsApp i zatwierdzone szablony, zgody, limit, brak dubli
 * i zapis w historii klienta. Gdy wysyłka API nie jest możliwa, warstwa zwraca status 'manual' z linkiem
 * do wysłania z telefonu firmy.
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
  refLabel?: string
  waTemplate?: {
    key: 'booking_offer' | 'booking_reminder' | 'booking_slot_freed' | 'booking_confirmed'
    params: string[]
  }
}

export interface CustomerMessageResult {
  status: 'sent' | 'manual' | 'failed' | 'duplicate' | 'pending_approval'
  channel: Channel
  manualLink?: string
  messageId?: string
  error?: string
}

export async function sendCustomerMessage(input: CustomerMessageInput): Promise<CustomerMessageResult> {
  const text = input.link ? `${input.text}\n${input.link.url}` : input.text
  const r = await sendViaClientComm({
    companyId: input.companyId,
    to: input.to,
    channel: input.channel ?? null,
    text,
    subject: input.subject ?? null,
    purpose: input.purpose,
    dedupeKey: input.dedupeKey ?? null,
    refType: input.refType ?? null,
    refId: input.refId ?? null,
    refLabel: input.refLabel ?? null,
    event: input.waTemplate?.key ?? null,
    waTemplate: input.waTemplate ? { key: input.waTemplate.key, params: input.waTemplate.params } : null,
  })
  return { status: r.status, channel: r.channel, manualLink: r.manualLink, messageId: r.messageId, error: r.error }
}
