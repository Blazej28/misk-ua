import { sendPushToUser } from '@/lib/push/send'
import { billingOnStatus } from '@/lib/comm-billing/server'
import { mergeStatus, normalizeCustomerPhone, providerStatus, type CommChannel } from './core'
import { storeCustomerFile } from './files'
import { INBOUND_HOOKS } from './inbound-hooks'
import { metaFetchMediaWith } from './providers'
import { unsealToken } from './secret'
import { sendCustomerMessage, type Attachment } from './send'
import { db, getSettings, isMissingTable, type ChannelRow } from './server'
import { CC_T } from './texts'

/**
 * Wiadomości od klientów na numer FIRMY (własny albo od MiSK). Trafiają wyłącznie do historii klienta tej firmy
 * (customer_messages) i do modułów z inbound-hooks.ts – nigdy do MiSKi AI ani do księgowej.
 */

export interface MetaLikeIncoming {
  id: string
  from: string
  text: string
  type: string
  media: { id: string; mimeType: string; fileName: string | null }[]
  contactName: string | null
  phoneNumberId: string | null
}

/**
 * Webhook Meta (wspólny adres z MiSKą): wiadomość na INNY numer niż numer MiSKi jest wiadomością do firmy.
 * Zwraca true, gdy wiadomość jest obsłużona tutaj (wtedy ścieżka MiSKi jej nie dotyka).
 */
export async function routeMetaToCompany(m: MetaLikeIncoming): Promise<boolean> {
  const miskaId = process.env.META_WA_PHONE_NUMBER_ID
  if (!m.phoneNumberId || !miskaId || m.phoneNumberId === miskaId) return false
  const { data, error } = await db()
    .from('customer_comm_channels')
    .select(
      'id, company_id, channel, mode, provider, status, sender_number, sender_name, provider_ref, waba_id, account_ref, secret_sealed, request_note, requested_at, activated_at, last_error',
    )
    .eq('provider', 'meta')
    .eq('channel', 'whatsapp')
    .eq('provider_ref', m.phoneNumberId)
    .neq('status', 'off')
    .limit(2)
  // Wiadomość klienta firmy nie może trafić do MiSKi tylko dlatego, że baza nie odpowiedziała
  if (error && !isMissingTable(error.message)) throw new Error(`kanał: ${error.message}`)
  const rows = (data ?? []) as ChannelRow[]
  // Numer nieprzypisany żadnej firmie: zostaje dotychczasowa ścieżka (bez zmian w komunikacji MiSKi)
  if (rows.length === 0) return false
  // Dwa wpisy (blokuje to unikalny indeks, ale na wszelki wypadek): nie zgadujemy firmy
  if (rows.length > 1) {
    console.warn('[client-comm/inbound] numer', m.phoneNumberId, 'przypisany do kilku firm – wiadomość pominięta')
    return true
  }
  const cfg = rows[0]
  const token =
    unsealToken(cfg.secret_sealed) || (cfg.mode === 'misk' ? (process.env.META_WA_ACCESS_TOKEN ?? null) : null)
  const attachments: Attachment[] = []
  if (token) {
    for (const [i, md] of m.media.slice(0, 5).entries()) {
      const f = await metaFetchMediaWith(token, md.id, 20 * 1024 * 1024)
      if (!f) continue
      const s = await storeCustomerFile({
        companyId: cfg.company_id,
        buffer: f.buffer,
        name: md.fileName || `${m.type}-${i + 1}`,
        mime: f.contentType,
      })
      if (!('error' in s)) attachments.push(s)
    }
  }
  const text = m.text || (m.media.length ? CC_T.inbound.attachmentOnly : m.type === 'audio' ? CC_T.inbound.voice : '')
  await saveInbound({
    cfg,
    channel: 'whatsapp',
    from: `+${m.from.replace(/\D/g, '')}`,
    providerId: m.id,
    text,
    attachments,
    contactName: m.contactName,
  })
  return true
}

/** Zapis wiadomości klienta + powiadomienie osób firmy + moduły (np. umawianie wizyt). Idempotentne po identyfikatorze dostawcy. */
export async function saveInbound(o: {
  cfg: ChannelRow
  channel: CommChannel
  from: string
  providerId: string
  text: string
  attachments?: Attachment[]
  contactName?: string | null
}): Promise<void> {
  const d = db()
  const companyId = o.cfg.company_id
  const phone = normalizeCustomerPhone(o.from) ?? o.from
  const { data: c } = await d
    .from('customer_contacts')
    .select('contractor_key, name')
    .eq('company_id', companyId)
    .eq('phone', phone)
    .limit(1)
  const contractorKey = (c?.[0]?.contractor_key as string | undefined) ?? null
  const { data: saved, error } = await d
    .from('customer_messages')
    .insert({
      company_id: companyId,
      contractor_key: contractorKey,
      direction: 'in',
      channel: o.channel,
      mode: 'api',
      provider: o.cfg.provider,
      status: 'received',
      from_address: phone,
      to_address: o.cfg.sender_number,
      body: o.text.slice(0, 4000),
      attachments: o.attachments ?? [],
      provider_message_id: o.providerId,
      sender_channel_id: o.cfg.id,
      sent_by_name: o.contactName ?? null,
      purpose: 'inbound',
    })
    .select('id')
    .single()
  if (error) {
    if (!/duplicate key|unique/i.test(error.message)) console.error('[client-comm/inbound] zapis:', error.message)
    return
  }
  await notifyCompany(
    companyId,
    (c?.[0]?.name as string | undefined) || o.contactName || phone,
    o.text,
    contractorKey,
  ).catch(() => undefined)
  for (const hook of INBOUND_HOOKS) {
    try {
      const r = await hook({
        companyId,
        fromPhone: phone,
        channel: o.channel,
        text: o.text,
        messageId: saved.id,
        contractorKey,
      })
      if (r.handled) {
        if (r.reply)
          await sendCustomerMessage({
            companyId,
            to: { phone, contractorKey },
            channel: o.channel,
            text: r.reply,
            purpose: 'auto_reply',
          })
        break
      }
    } catch (e) {
      console.error('[client-comm/inbound] moduł:', (e as Error).message)
    }
  }
}

async function notifyCompany(companyId: string, who: string, text: string, contractorKey: string | null) {
  const settings = await getSettings(companyId)
  const roles = Array.from(new Set(['company_owner', ...settings.allowed_roles]))
  const { data } = await db()
    .from('company_users')
    .select('user_id, role')
    .eq('company_id', companyId)
    .in('role', roles)
  const url = contractorKey
    ? `/invoices/contractors/${encodeURIComponent(contractorKey)}?tab=komunikacja`
    : '/settings/komunikacja-klientow?tab=historia'
  for (const u of data ?? []) {
    await sendPushToUser(String(u.user_id), {
      title: CC_T.inbound.pushTitle(who),
      body: text.slice(0, 140),
      url,
      companyId,
      tag: `client-comm-${companyId}`,
    }).catch(() => 0)
  }
}

/** Statusy (wysłano / dostarczono / przeczytano / błąd) dla wiadomości firm – z webhooka Meta. */
export async function applyProviderStatus(
  providerMessageId: string,
  status: string,
  error?: string | null,
  pricing?: { billable?: boolean | null; category?: string | null } | null,
  /** Firma, której token podpisał webhook: zmiana tylko jej wiadomości (przegląd 15.12, E9). */
  companyId?: string | null,
): Promise<void> {
  const next = providerStatus(status)
  if (!providerMessageId || !next) return
  // Rozliczenie (28E): doręczona → cena końcowa, nieudana → zwrot blokady. Klucze operacji chronią przed powtórkami webhooka.
  await billingOnStatus(providerMessageId, next, pricing ?? null, companyId).catch(e =>
    console.error('[client-comm] rozliczenie statusu:', (e as Error).message),
  )
  const d = db()
  const { data } = await d
    .from('customer_messages')
    .select('id, status, company_id')
    .eq('provider_message_id', providerMessageId)
    .eq('direction', 'out')
    .limit(1)
  const row = data?.[0]
  if (!row || (companyId && row.company_id !== companyId)) return
  const merged = mergeStatus(String(row.status), next)
  if (merged === row.status && !error) return
  const now = new Date().toISOString()
  await d
    .from('customer_messages')
    .update({
      status: merged,
      ...(merged === 'delivered' ? { delivered_at: now } : {}),
      ...(merged === 'read' ? { read_at: now } : {}),
      ...(error && merged === 'failed' ? { error: error.slice(0, 500) } : {}),
    })
    .eq('id', row.id)
}
