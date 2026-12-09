import { sendEmail, textToHtml } from '@/lib/email/send'
import { appBaseUrl } from '@/lib/email/signature'
import { isDemoCompany } from '@/lib/demo/guard'
import { CC_COUNTRY } from './country'
import {
  decideRoute,
  estimateCost,
  monthStart,
  normalizeCustomerPhone,
  normalizeEmail,
  manualLink,
  senderViolation,
  waWindowOpen,
  type CommChannel,
  type Route,
} from './core'
import { metaMedia, metaTemplate, metaText, miskTwilioCredentials, smsapiSend, twilioSend, type SendResult } from './providers'
import { unsealToken } from './secret'
import {
  apiSentThisMonth,
  companyName,
  db,
  getChannels,
  getContact,
  getSettings,
  lastInboundAt,
  reservedSenders,
  type ChannelRow,
} from './server'
import { CC_T } from './texts'
import { CLIENT_WA_TEMPLATES, DEFAULT_WA_TEMPLATE } from './wa-templates'
import { afterSent, releaseMessage, reserveForMessage } from '@/lib/comm-billing/server'

/**
 * Jedno miejsce wysyłki wiadomości FIRMY do JEJ klienta (28A/28B/28C, także umawianie wizyt 28D).
 * Pilnuje: nadawcy tej firmy (nigdy numer MiSKI), okna 24 h WhatsApp i zatwierdzonych szablonów, zgód,
 * limitu miesięcznego, braku dubli (dedupeKey) i zapisu w historii klienta (customer_messages).
 */

export interface Attachment {
  /** Token bezpiecznego linku (customer_shared_files) */
  token: string
  name: string
  mime: string
}

export interface SendInput {
  companyId: string
  to: { phone?: string | null; email?: string | null; name?: string | null; contractorKey?: string | null }
  channel?: CommChannel | null
  text: string
  subject?: string | null
  /** Do czego wiadomość: 'manual' (ręcznie z kartoteki), 'notification' (28C), 'booking' (28D), 'marketing' … */
  purpose: string
  dedupeKey?: string | null
  refType?: string | null
  refId?: string | null
  refLabel?: string | null
  event?: string | null
  actor?: { id: string; name?: string | null } | null
  /** Zatwierdzony szablon WhatsApp na wypadek zamkniętego okna 24 h (klucz z wa-templates.ts albo nazwa szablonu Meta) */
  waTemplate?: { key?: string | null; name?: string | null; params?: string[] } | null
  attachments?: Attachment[]
  /** true = wiadomość czeka na zatwierdzenie (Ustawienia → Komunikacja z klientami → Do zatwierdzenia) */
  requireApproval?: boolean
}

export type SendStatus = 'sent' | 'manual' | 'failed' | 'duplicate' | 'pending_approval'

export interface SendOutput {
  status: SendStatus
  channel: CommChannel
  manualLink?: string
  messageId?: string
  error?: string
  /** Dlaczego ręcznie: mode | window | inactive | no_sender | consent | limit */
  reason?: string
}

const sharedLink = (token: string) => `${appBaseUrl()}/k/${token}`

function withLinks(text: string, attachments: Attachment[] | undefined): string {
  if (!attachments?.length) return text
  return [text, ...attachments.map(a => `${a.name}: ${sharedLink(a.token)}`)].join('\n')
}

/** Kanał, gdy wywołujący go nie podał: preferowany klienta → WhatsApp → SMS → e-mail. */
function pickChannel(pref: CommChannel | null | undefined, phone: string | null, email: string | null): CommChannel | null {
  if (pref === 'email' && email) return 'email'
  if (pref && pref !== 'email' && phone) return pref
  if (phone) return 'whatsapp'
  if (email) return 'email'
  return null
}

export async function sendCustomerMessage(input: SendInput): Promise<SendOutput> {
  const companyId = input.companyId
  const key = input.to.contractorKey ?? null
  const contact = key ? await getContact(companyId, key).catch(() => null) : null
  const phone = normalizeCustomerPhone(input.to.phone ?? contact?.phone ?? null)
  const email = normalizeEmail(input.to.email ?? contact?.email ?? null)
  const channel = input.channel ?? pickChannel(contact?.preferred_channel, phone, email)
  if (!channel) return { status: 'failed', channel: input.channel ?? 'whatsapp', error: CC_T.err.noContact }
  const toAddress = channel === 'email' ? email : phone
  if (!toAddress) return { status: 'failed', channel, error: channel === 'email' ? CC_T.err.noEmail : CC_T.err.noPhone }
  const text = input.text.trim()
  if (!text) return { status: 'failed', channel, error: CC_T.err.emptyText }

  // Zgody: marketing tylko za zgodą; klient, który wycofał zgodę na wiadomości, nie dostaje ich automatycznie
  if (input.purpose === 'marketing' && contact?.consent_marketing !== true) return { status: 'failed', channel, error: CC_T.err.noMarketingConsent, reason: 'consent' }

  const row = {
    company_id: companyId,
    contractor_key: key,
    direction: 'out',
    channel,
    mode: 'api',
    provider: null as string | null,
    status: input.requireApproval ? 'pending_approval' : 'sent',
    to_address: toAddress,
    subject: input.subject ?? null,
    body: text.slice(0, 4000),
    attachments: input.attachments ?? [],
    ref_type: input.refType ?? null,
    ref_id: input.refId ?? null,
    ref_label: input.refLabel?.slice(0, 200) ?? null,
    event: input.event ?? null,
    purpose: input.purpose,
    dedupe_key: input.dedupeKey ?? null,
    template_key: input.waTemplate?.key ?? input.waTemplate?.name ?? null,
    sent_by: input.actor?.id ?? null,
    sent_by_name: input.actor?.name ?? null,
    currency: CC_COUNTRY.currency,
  }
  const { data: saved, error } = await db().from('customer_messages').insert(row).select('id').single()
  if (error) {
    if (/duplicate key|unique/i.test(error.message)) return { status: 'duplicate', channel }
    return { status: 'failed', channel, error: error.message }
  }
  if (input.requireApproval) return { status: 'pending_approval', channel, messageId: saved.id }
  return dispatchMessage(saved.id, { waTemplate: input.waTemplate ?? null, consentWithdrawn: contact?.consent_service === false })
}

interface MessageRow {
  id: string
  company_id: string
  contractor_key: string | null
  channel: CommChannel
  status: string
  to_address: string
  subject: string | null
  body: string
  attachments: Attachment[] | null
  template_key: string | null
  purpose: string | null
}

/**
 * Wysyła zapisaną wiadomość (od razu albo po zatwierdzeniu). Nadawca jest ustalany TU, z bazy, dla company_id
 * wiadomości – przeglądarka nigdy nie podaje numeru ani tokenu nadawcy.
 */
export async function dispatchMessage(
  messageId: string,
  o: { waTemplate?: SendInput['waTemplate']; consentWithdrawn?: boolean; approvedBy?: { id: string; name?: string | null } | null } = {},
): Promise<SendOutput> {
  const d = db()
  const { data: m } = await d.from('customer_messages').select('id, company_id, contractor_key, channel, status, to_address, subject, body, attachments, template_key, purpose').eq('id', messageId).maybeSingle()
  const msg = m as MessageRow | null
  if (!msg) return { status: 'failed', channel: 'whatsapp', error: CC_T.err.notFound }
  const companyId = msg.company_id
  const channel = msg.channel
  const [settings, channels] = await Promise.all([getSettings(companyId), getChannels(companyId)])
  const cfg = channels[channel]
  const reserved = reservedSenders()
  const windowOpen = channel === 'whatsapp' ? waWindowOpen(await lastInboundAt(companyId, msg.to_address)) : true
  const tplName = resolveWaTemplate(o.waTemplate ?? (msg.template_key ? { key: msg.template_key } : null))
  let route: Route = decideRoute({ channel, cfg, companyId, reserved, windowOpen, waTemplate: tplName })
  let reason: string | undefined = route.kind === 'manual' ? route.reason : undefined
  // Klient wycofał zgodę: nic automatycznie, tylko ręcznie z telefonu przedsiębiorcy
  if (o.consentWithdrawn && route.kind !== 'manual' && channel !== 'email') {
    route = { kind: 'manual', reason: 'no_sender' }
    reason = 'consent'
  }
  if (route.kind !== 'manual' && channel !== 'email' && settings.monthly_limit > 0) {
    if ((await apiSentThisMonth(companyId, monthStart())) >= settings.monthly_limit) {
      route = { kind: 'manual', reason: 'no_sender' }
      reason = 'limit'
    }
  }
  if (route.kind !== 'manual' && (await isDemoCompany(companyId))) {
    route = { kind: 'manual', reason: 'mode' }
    reason = 'demo'
  }
  const fullText = withLinks(msg.body, msg.attachments ?? undefined)
  // Rozliczenie (28E): pakiet albo blokada kwoty z salda PRZED wysyłką; brak środków / limit → wysyłka ręczna
  let billedPrice: number | null = null
  if (route.kind !== 'manual' && channel !== 'email') {
    const bill = await reserveForMessage({
      messageId: msg.id,
      companyId,
      channel,
      routeKind: route.kind,
      mode: cfg?.mode,
      purpose: msg.purpose,
      to: msg.to_address,
      text: route.kind === 'api_template' ? '' : fullText,
    }).catch(e => {
      console.error('[client-comm] rozliczenie:', (e as Error).message)
      return { ok: false as const, reason: 'balance' as const }
    })
    if (!bill.ok) {
      route = { kind: 'manual', reason: 'no_sender' }
      reason = `billing_${bill.reason}`
    } else if (bill.billed) billedPrice = bill.price
  }
  const approved = o.approvedBy ? { approved_by: o.approvedBy.id, approved_by_name: o.approvedBy.name ?? null } : {}

  if (route.kind === 'manual') {
    const link = manualLink(channel, msg.to_address, fullText, msg.subject ?? undefined)
    await d.from('customer_messages').update({ mode: 'manual', provider: 'manual', status: 'manual_ready', error: null, cost: 0, ...approved }).eq('id', msg.id)
    return { status: 'manual', channel, manualLink: link ?? undefined, messageId: msg.id, reason }
  }

  let r: SendResult
  let provider: string = cfg?.provider ?? 'resend'
  if (channel === 'email') {
    provider = 'resend'
    r = await sendCompanyEmail(companyId, settings, msg, fullText)
  } else {
    // Ostatnia kontrola tuż przed wysyłką (nadawca tej firmy, aktywny, nie numer MiSKI)
    const v = senderViolation(companyId, cfg, reserved)
    if (v || !cfg) {
      await d.from('customer_messages').update({ status: 'failed', error: `sender:${v}` }).eq('id', msg.id)
      return { status: 'failed', channel, messageId: msg.id, error: CC_T.err.sender }
    }
    r = await sendViaChannel(cfg, msg, route, fullText, companyId)
  }
  const cost = billedPrice ?? estimateCost(channel, route.kind, settings)
  if (!r.ok) {
    if (billedPrice !== null) await releaseMessage(msg.id).catch(e => console.error('[client-comm] zwrot blokady:', (e as Error).message))
    await d.from('customer_messages').update({ provider, status: 'failed', error: r.error.slice(0, 500), from_address: cfg?.sender_number ?? null, sender_channel_id: cfg?.id ?? null, ...approved }).eq('id', msg.id)
    return { status: 'failed', channel, messageId: msg.id, error: r.error }
  }
  await d
    .from('customer_messages')
    .update({
      provider,
      mode: 'api',
      status: 'sent',
      provider_message_id: r.id || null,
      from_address: channel === 'email' ? null : cfg?.sender_number ?? null,
      sender_channel_id: cfg?.id ?? null,
      template_key: route.kind === 'api_template' ? route.template : msg.template_key,
      sent_at: new Date().toISOString(),
      cost,
      error: null,
      ...approved,
    })
    .eq('id', msg.id)
  if (billedPrice !== null) await afterSent(msg.id, provider).catch(e => console.error('[client-comm] rozliczenie po wysyłce:', (e as Error).message))
  return { status: 'sent', channel, messageId: msg.id }
}

function resolveWaTemplate(t: SendInput['waTemplate'] | null | undefined): string | null {
  if (t?.name) return t.name
  if (t?.key && CLIENT_WA_TEMPLATES[t.key]) return CLIENT_WA_TEMPLATES[t.key].name
  if (t?.key) return t.key
  return CLIENT_WA_TEMPLATES[DEFAULT_WA_TEMPLATE]?.name ?? null
}

async function sendViaChannel(cfg: ChannelRow, msg: MessageRow, route: Route, fullText: string, companyId: string): Promise<SendResult> {
  const secret = unsealToken(cfg.secret_sealed)
  if (cfg.provider === 'meta') {
    // Własny numer: token firmy. Numer od MiSK: token systemowy MiSK (to inny numer niż MiSKA – pilnuje senderViolation).
    const token = secret || (cfg.mode === 'misk' ? process.env.META_WA_ACCESS_TOKEN : null)
    if (!token || !cfg.provider_ref) return { ok: false, error: 'no_token' }
    const s = { phoneNumberId: cfg.provider_ref, token }
    if (route.kind === 'api_template') {
      const def = Object.values(CLIENT_WA_TEMPLATES).find(t => t.name === route.template)
      const company = await companyName(companyId)
      const params = (def?.params ?? ['company', 'text']).map(p => (p === 'company' ? company : p === 'text' ? fullText.replace(/\n+/g, ' · ') : ''))
      return metaTemplate(s, msg.to_address, route.template, params)
    }
    const r = await metaText(s, msg.to_address, fullText)
    // Zdjęcia idą dodatkowo jako obrazek (link podpisany na 1 h – Meta pobiera plik od razu)
    if (r.ok) {
      for (const a of (msg.attachments ?? []).filter(x => x.mime.startsWith('image/')).slice(0, 5)) {
        const url = await signedUrlFor(companyId, a.token)
        if (url) await metaMedia(s, msg.to_address, url, { image: true })
      }
    }
    return r
  }
  if (cfg.provider === 'twilio') {
    let creds: { accountSid: string; authToken: string } | null = null
    if (secret) {
      const [sid, tok] = secret.split(':')
      if (sid && tok) creds = { accountSid: sid, authToken: tok }
    } else if (cfg.mode === 'misk') creds = miskTwilioCredentials()
    if (!creds || !cfg.sender_number) return { ok: false, error: 'no_token' }
    const img = (msg.attachments ?? []).find(x => x.mime.startsWith('image/'))
    const mediaUrl = cfg.channel === 'whatsapp' && img ? await signedUrlFor(companyId, img.token) : null
    return twilioSend(
      { ...creds, from: cfg.account_ref?.startsWith('MG') ? cfg.account_ref : cfg.sender_number },
      { channel: cfg.channel === 'whatsapp' ? 'whatsapp' : 'sms', to: msg.to_address, body: fullText, mediaUrl, statusCallback: `${appBaseUrl()}/api/client-comm/twilio` },
    )
  }
  if (cfg.provider === 'smsapi') {
    const token = secret || (cfg.mode === 'misk' ? process.env.SMSAPI_TOKEN : null)
    if (!token) return { ok: false, error: 'no_token' }
    return smsapiSend({ token, from: cfg.sender_name || (cfg.mode === 'misk' ? process.env.SMSAPI_FROM : null), to: msg.to_address, body: fullText })
  }
  return { ok: false, error: 'provider' }
}

async function sendCompanyEmail(companyId: string, settings: { reply_to_email: string | null; email_sender_name: string | null }, msg: MessageRow, fullText: string): Promise<SendResult> {
  const company = await companyName(companyId)
  const base = process.env.EMAIL_FROM || ''
  const addr = /<([^>]+)>/.exec(base)?.[1] ?? base
  const name = (settings.email_sender_name || company || '').replace(/["<>]/g, '').trim()
  const r = await sendEmail({
    from: addr && name ? `${name} <${addr}>` : undefined,
    to: [msg.to_address],
    replyTo: settings.reply_to_email || undefined,
    subject: msg.subject || CC_T.emailSubject(company),
    html: textToHtml(fullText),
    text: fullText,
  })
  return 'error' in r ? { ok: false, error: r.error } : { ok: true, id: r.id }
}

/** Podpisany adres pliku z bezpiecznego linku (tylko pliki tej firmy). */
export async function signedUrlFor(companyId: string, token: string, seconds = 3600): Promise<string | null> {
  const d = db()
  const { data: f } = await d.from('customer_shared_files').select('bucket, path, company_id').eq('token', token).maybeSingle()
  if (!f || f.company_id !== companyId) return null
  const { data } = await d.storage.from(f.bucket as string).createSignedUrl(f.path as string, seconds)
  return data?.signedUrl ?? null
}
