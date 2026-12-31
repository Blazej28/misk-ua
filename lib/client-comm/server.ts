import { createServiceRoleClient } from '@/lib/supabase/server'
import { CC_COUNTRY } from './country'
import {
  CHANNELS,
  DEFAULT_ALLOWED_ROLES,
  EVENTS,
  type ChannelConfig,
  type CommChannel,
  type CommEvent,
  type ReservedSenders,
} from './core'
import { CC_T } from './texts'

/**
 * Komunikacja firmy z klientami – dostęp do bazy (tylko serwer, tabele z RLS bez polityk).
 * Każde zapytanie jest zawężone do company_id – firmy nie widzą nawzajem swoich numerów, klientów ani historii.
 */

export const db = () => createServiceRoleClient()

export interface CommSettings {
  company_id: string
  allowed_roles: string[]
  reply_to_email: string | null
  email_sender_name: string | null
  price_sms: number
  price_wa: number
  price_wa_template: number
  monthly_limit: number
}

export interface ChannelRow extends ChannelConfig {
  id: string
  waba_id: string | null
  account_ref: string | null
  secret_sealed: string | null
  request_note: string | null
  requested_at: string | null
  activated_at: string | null
  last_error: string | null
}

export interface TemplateRow {
  event: CommEvent
  body: string
  channel: CommChannel | null
  auto: boolean
  active: boolean
  wa_template: string | null
}

export interface ContactRow {
  company_id: string
  contractor_key: string
  name: string | null
  phone: string | null
  email: string | null
  preferred_channel: CommChannel | null
  consent_service: boolean | null
  consent_service_at: string | null
  consent_service_source: string | null
  consent_marketing: boolean | null
  consent_marketing_at: string | null
  consent_marketing_source: string | null
  notes: string | null
  updated_at?: string | null
}

/** Brak tabel (migracja nie uruchomiona) – czytelny komunikat zamiast błędu bazy. */
export function isMissingTable(message: string | undefined | null): boolean {
  return !!message && /relation .* does not exist|Could not find the table|schema cache/i.test(message)
}

export async function getSettings(companyId: string): Promise<CommSettings> {
  const { data, error } = await db()
    .from('customer_comm_settings')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error && !isMissingTable(error.message)) throw new Error(error.message)
  return {
    company_id: companyId,
    allowed_roles: (data?.allowed_roles as string[] | null) ?? [...DEFAULT_ALLOWED_ROLES],
    reply_to_email: data?.reply_to_email ?? null,
    email_sender_name: data?.email_sender_name ?? null,
    price_sms: num(data?.price_sms, CC_COUNTRY.defaultPrices.price_sms),
    price_wa: num(data?.price_wa, CC_COUNTRY.defaultPrices.price_wa),
    price_wa_template: num(data?.price_wa_template, CC_COUNTRY.defaultPrices.price_wa_template),
    monthly_limit: Number(data?.monthly_limit ?? 0) || 0,
  }
}

const num = (v: unknown, d: number) => (v === null || v === undefined || v === '' ? d : Number(v))

const CHANNEL_COLS =
  'id, company_id, channel, mode, provider, status, sender_number, sender_name, provider_ref, waba_id, account_ref, secret_sealed, request_note, requested_at, activated_at, last_error'

export async function getChannels(companyId: string): Promise<Record<CommChannel, ChannelRow | null>> {
  const out: Record<CommChannel, ChannelRow | null> = { whatsapp: null, sms: null, email: null }
  const { data, error } = await db().from('customer_comm_channels').select(CHANNEL_COLS).eq('company_id', companyId)
  if (error && !isMissingTable(error.message)) throw new Error(error.message)
  for (const r of (data ?? []) as ChannelRow[]) if (CHANNELS.includes(r.channel)) out[r.channel] = r
  return out
}

/** Kanał bez sekretów – do przeglądarki. */
export function publicChannel(r: ChannelRow | null) {
  if (!r) return null
  const { secret_sealed, ...rest } = r
  return { ...rest, has_secret: !!secret_sealed }
}

export async function getTemplates(companyId: string): Promise<Record<CommEvent, TemplateRow>> {
  const { data, error } = await db()
    .from('customer_msg_templates')
    .select('event, body, channel, auto, active, wa_template')
    .eq('company_id', companyId)
  if (error && !isMissingTable(error.message)) throw new Error(error.message)
  const saved = new Map(((data ?? []) as TemplateRow[]).map(t => [t.event, t]))
  const out = {} as Record<CommEvent, TemplateRow>
  for (const e of EVENTS) {
    out[e] = saved.get(e) ?? {
      event: e,
      body: CC_T.defaultTemplates[e],
      channel: null,
      auto: false,
      active: true,
      wa_template: null,
    }
  }
  return out
}

/** Numery MiSKi i biura: z nich nigdy nie wysyłamy wiadomości firm do ich klientów. */
export function reservedSenders(): ReservedSenders {
  return {
    phoneNumberIds: [process.env.META_WA_PHONE_NUMBER_ID ?? ''].filter(Boolean),
    numbers: [process.env.META_WA_DISPLAY_NUMBER ?? ''].filter(Boolean),
  }
}

export async function getContact(companyId: string, key: string): Promise<ContactRow | null> {
  const { data, error } = await db()
    .from('customer_contacts')
    .select('*')
    .eq('company_id', companyId)
    .eq('contractor_key', key)
    .maybeSingle()
  if (error && !isMissingTable(error.message)) throw new Error(error.message)
  return (data as ContactRow | null) ?? null
}

/** Ostatnia wiadomość klienta na WhatsApp numeru tej firmy (okno 24 h). */
export async function lastInboundAt(
  companyId: string,
  phone: string,
  channel: CommChannel = 'whatsapp',
): Promise<string | null> {
  const { data } = await db()
    .from('customer_messages')
    .select('created_at')
    .eq('company_id', companyId)
    .eq('direction', 'in')
    .eq('channel', channel)
    .eq('from_address', phone)
    .order('created_at', { ascending: false })
    .limit(1)
  return (data?.[0]?.created_at as string | undefined) ?? null
}

/** Liczba wiadomości wysłanych przez API w tym miesiącu (limit firmy). */
export async function apiSentThisMonth(companyId: string, since: string): Promise<number> {
  const { count } = await db()
    .from('customer_messages')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('direction', 'out')
    .eq('mode', 'api')
    .in('channel', ['whatsapp', 'sms'])
    .gte('created_at', since)
  return count ?? 0
}

export async function companyName(companyId: string): Promise<string> {
  const { data } = await db().from('companies').select('name').eq('id', companyId).maybeSingle()
  return (data?.name as string | undefined) ?? ''
}

/** Imię i nazwisko osoby (kto wysłał wiadomość). */
export async function userName(userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null
  const { data } = await db().from('users').select('name, email').eq('id', userId).maybeSingle()
  return (data?.name as string | undefined) || (data?.email as string | undefined) || null
}
