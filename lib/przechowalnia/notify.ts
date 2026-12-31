import { sendEmail } from '@/lib/email/send'
import { brandedFrom, companyEmailHtml } from '@/lib/email/brand-layout'
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'
import { isDemoCompany } from '@/lib/demo/guard'
import { smsapiDeliver } from '@/lib/comm/sms'
import { appBaseUrl } from '@/lib/email/signature'
import { COUNTRY, fmtDate, fmtDateTime } from './country'
import {
  minTread,
  phoneDigits,
  seasonReminderToday,
  smsLink,
  storageEndDue,
  todayLocal,
  whatsappLink,
  type Channel,
} from './core'
import { addEvent, db, getSettings, type Actor } from './server'
import { T } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Wiadomości do klientów przechowalni:
 *  - e-mail: wysyłamy od razu (Resend),
 *  - SMS: wysyłamy przez SMSAPI, gdy na serwerze jest SMSAPI_TOKEN (i w ustawieniach „SMS automatycznie”);
 *    bez bramki – wiadomość czeka na liście „do wysłania” z linkiem „sms:” (wysyła użytkownik ze swojego telefonu),
 *  - WhatsApp: zawsze link wa.me z gotową treścią (Meta nie pozwala pisać pierwszym z numeru MiSKi).
 * Każda wiadomość jest zapisana w tire_messages; klucz dedupe_key pilnuje, żeby przypomnienie nie wyszło dwa razy.
 */

export interface MsgCustomer {
  id: string
  name: string
  phone: string | null
  email: string | null
  preferred_channel: Channel
  booking_token: string
  consent_reminders?: boolean
}

export const smsConfigured = () => !!process.env.SMSAPI_TOKEN

export function customerLink(token: string): string {
  return `${appBaseUrl()}/o/${token}`
}

async function companyName(companyId: string): Promise<string> {
  const { data } = await db().from('companies').select('name').eq('id', companyId).maybeSingle()
  return data?.name ?? ''
}

async function sendSms(to: string, message: string): Promise<{ ok: true } | { error: string }> {
  const d = phoneDigits(to)
  if (!d) return { error: T.err.badPhone }
  const r = await smsapiDeliver({
    token: process.env.SMSAPI_TOKEN ?? '',
    from: process.env.SMSAPI_FROM,
    digits: d,
    body: message,
  })
  return r.ok ? { ok: true } : { error: `${T.err.smsFailed} ${r.error}` }
}

/** Kanał dla wiadomości automatycznej: e-mail → SMS (bramka) → preferowany do wysłania ręcznie. */
function autoChannel(c: MsgCustomer, s: { auto_email: boolean; auto_sms: boolean }): Channel | null {
  if (c.preferred_channel === 'email' && c.email && s.auto_email) return 'email'
  if (c.preferred_channel === 'sms' && c.phone && s.auto_sms && smsConfigured()) return 'sms'
  if (c.email && s.auto_email) return 'email'
  if (c.phone && s.auto_sms && smsConfigured()) return 'sms'
  if (c.phone) return c.preferred_channel === 'email' ? 'sms' : c.preferred_channel
  return null
}

export interface SendResult {
  ok: true
  sent: boolean
  open_url?: string | null
  skipped?: boolean
  channel: Channel
}

/**
 * Wysyła (albo przygotowuje) wiadomość. auto = z crona (nie otwieramy nic w przeglądarce, ręczne kanały czekają w kolejce).
 */
export async function sendCustomerMessage(
  companyId: string,
  o: {
    customer: MsgCustomer
    setId?: string | null
    kind: string
    body: string
    channel?: Channel | null
    dedupeKey?: string | null
    actor?: Actor | null
    auto?: boolean
    withLink?: boolean
  },
): Promise<SendResult | { error: string }> {
  const settings = await getSettings(companyId)
  const channel = o.channel ?? (o.auto ? autoChannel(o.customer, settings) : o.customer.preferred_channel)
  if (!channel) return { error: T.err.noContact(T.channel[o.customer.preferred_channel]) }
  const to = channel === 'email' ? o.customer.email : o.customer.phone
  if (!to) return { error: T.err.noContact(T.channel[channel]) }
  const d = db()
  const { data: row, error } = await d
    .from('tire_messages')
    .insert({
      company_id: companyId,
      customer_id: o.customer.id,
      set_id: o.setId ?? null,
      kind: o.kind,
      channel,
      dedupe_key: o.dedupeKey ?? null,
      to_address: to,
      body: o.body,
      status: 'pending',
      created_by: o.actor?.id ?? null,
    })
    .select('id')
    .single()
  if (error) {
    if (/duplicate key|unique/i.test(error.message)) return { ok: true, sent: false, skipped: true, channel }
    return { error: safeErrorText(error.message) }
  }
  const finish = async (status: 'sent' | 'pending' | 'failed', err?: string) => {
    await d
      .from('tire_messages')
      .update({ status, error: err ?? null, sent_at: status === 'sent' ? new Date().toISOString() : null })
      .eq('id', row.id)
    if (status !== 'failed')
      await addEvent(companyId, {
        set_id: o.setId ?? null,
        customer_id: o.customer.id,
        kind: 'message',
        label: T.ev.message(T.msgKind[o.kind] ?? o.kind, T.channel[channel]),
        actor: o.actor ?? null,
        data: { message_id: row.id, status },
      })
  }
  if (channel === 'email') {
    const company = await companyName(companyId)
    const link = o.withLink !== false ? customerLink(o.customer.booking_token) : null
    const r = await sendEmail({
      from: company ? brandedFrom(company) : undefined,
      to: [to],
      subject: T.msg.subject(company),
      html: companyEmailHtml(company, o.body, link ? { label: T.msg.button, url: link } : undefined),
      text: o.body,
    })
    if ('error' in r) {
      await finish('failed', r.error)
      return { error: r.error }
    }
    await finish('sent')
    return { ok: true, sent: true, channel }
  }
  if (
    channel === 'sms' &&
    smsConfigured() &&
    (o.auto ? settings.auto_sms : true) &&
    !(await isDemoCompany(companyId))
  ) {
    const r = await sendSms(to, o.body)
    if ('error' in r) {
      await finish('failed', r.error)
      return { error: r.error }
    }
    await finish('sent')
    return { ok: true, sent: true, channel }
  }
  // SMS bez bramki i WhatsApp: do wysłania z telefonu użytkownika
  const url = channel === 'whatsapp' ? whatsappLink(to, o.body) : smsLink(to, o.body)
  if (!url) {
    await finish('failed', T.err.badPhone)
    return { error: T.err.badPhone }
  }
  if (o.auto) {
    await finish('pending')
    return { ok: true, sent: false, channel }
  }
  // ręcznie: użytkownik od razu otwiera WhatsApp/SMS – zapisujemy jako wysłane
  await finish('sent')
  return { ok: true, sent: false, open_url: url, channel }
}

export function outboxLink(m: { channel: string; to_address: string | null; body: string }): string | null {
  return m.channel === 'whatsapp'
    ? whatsappLink(m.to_address, m.body)
    : m.channel === 'sms'
      ? smsLink(m.to_address, m.body)
      : null
}

// ───────────────────────── treści ─────────────────────────

export function setDesc(s: {
  season: string
  quantity: number
  brand?: string | null
  size?: string | null
  with_rims?: boolean
}) {
  return [
    `${s.quantity} ${T.print.pieces}`,
    T.season[s.season as 'winter'] ?? s.season,
    s.brand,
    s.size,
    s.with_rims ? T.form.withRims.toLowerCase() : null,
  ]
    .filter(Boolean)
    .join(', ')
}

/** Treść wiadomości ręcznej z karty kompletu (potwierdzenie przyjęcia/wydania, nowe opony). */
export async function composeForSet(
  companyId: string,
  setId: string,
  kind: 'receipt' | 'release' | 'replacement',
): Promise<{ customer: MsgCustomer; body: string } | null> {
  const d = db()
  const { data: set } = await d.from('tire_sets').select('*').eq('company_id', companyId).eq('id', setId).maybeSingle()
  if (!set) return null
  const { data: customer } = await d.from('tire_customers').select('*').eq('id', set.customer_id).maybeSingle()
  if (!customer) return null
  const company = await companyName(companyId)
  const link = customerLink(customer.booking_token)
  let place = ''
  if (set.location_id) {
    const { data: l } = await d
      .from('tire_locations')
      .select('sector, rack, shelf')
      .eq('id', set.location_id)
      .maybeSingle()
    place = [l?.sector, l?.rack, l?.shelf].filter(Boolean).join('-')
  }
  const body =
    kind === 'receipt'
      ? T.msg.receipt({ company, set: set.number, desc: setDesc(set), place, until: fmtDate(set.storage_until), link })
      : kind === 'release'
        ? T.msg.release({ company, set: set.number, desc: setDesc(set), date: fmtDate(todayLocal()) })
        : T.msg.replacement({ company, set: set.number, tread: treadText(set.tread_mm), link })
  return { customer, body }
}

function treadText(t: number[] | null | undefined): string {
  const m = minTread(t)
  return m === null ? T.condition.worn.toLowerCase() : `${String(m).replace('.', ',')} mm`
}

export async function bookingConfirmedText(companyId: string, startsAt: string): Promise<string> {
  return T.msg.bookingConfirmed({ company: await companyName(companyId), when: fmtDateTime(startsAt) })
}

// ───────────────────────── automatyczne przypomnienia (cron) ─────────────────────────

/**
 * Raz dziennie: przypomnienia sezonowe, koniec okresu przechowywania i informacja o nowych oponach.
 * Firmy z wyłączonym modułem są pomijane. Dubli pilnuje tire_messages.dedupe_key.
 */
export async function runTireReminders(
  deadline: number,
  skipCompanies: Set<string>,
): Promise<{ season: number; storageEnd: number; replacement: number }> {
  const d = db()
  const today = todayLocal()
  const out = { season: 0, storageEnd: 0, replacement: 0 }
  const sets = await fetchAll((a, b) =>
    d
      .from('tire_sets')
      .select(
        'id, company_id, number, customer_id, season, status, storage_until, end_notified_for, needs_replacement, replacement_notified_at, tread_mm, quantity, brand, size, with_rims',
      )
      .eq('status', 'stored')
      .order('id')
      .range(a, b),
  )
  const byCompany = new Map<string, typeof sets>()
  for (const s of sets ?? []) {
    if (skipCompanies.has(s.company_id)) continue
    byCompany.set(s.company_id, [...(byCompany.get(s.company_id) ?? []), s])
  }
  for (const [companyId, list] of byCompany) {
    if (Date.now() > deadline) break
    const settings = await getSettings(companyId)
    const company = await companyName(companyId)
    const ids = [...new Set(list.map(s => s.customer_id))]
    const customers: Record<string, unknown>[] = []
    for (const part of chunks(ids, 200)) {
      const { data } = await d.from('tire_customers').select('*').in('id', part)
      customers.push(...(data ?? []))
    }
    const cust = new Map(
      (customers ?? []).map(c => [c.id as string, c as unknown as MsgCustomer & { consent_reminders: boolean }]),
    )
    const season = seasonReminderToday(today, settings)
    if (season) {
      const perCustomer = new Map<string, string[]>()
      for (const s of list)
        if (s.season === season.season)
          perCustomer.set(s.customer_id, [...(perCustomer.get(s.customer_id) ?? []), s.number])
      for (const [cid, nums] of perCustomer) {
        if (Date.now() > deadline) break
        const c = cust.get(cid)
        if (!c || !c.consent_reminders) continue
        const r = await sendCustomerMessage(companyId, {
          customer: c,
          kind: 'season',
          body: T.msg.season({
            company,
            season: season.kind,
            sets: nums.join(', '),
            link: settings.booking_enabled ? customerLink(c.booking_token) : null,
          }),
          dedupeKey: `${season.key}:${cid}`,
          auto: true,
        })
        if ('ok' in r && !r.skipped) out.season++
      }
    }
    for (const s of list) {
      if (Date.now() > deadline) break
      const c = cust.get(s.customer_id)
      if (!c || !c.consent_reminders) continue
      if (storageEndDue(s, today, settings.storage_end_days)) {
        const r = await sendCustomerMessage(companyId, {
          customer: c,
          setId: s.id,
          kind: 'storage_end',
          body: T.msg.storageEnd({
            company,
            set: s.number,
            until: fmtDate(s.storage_until),
            link: customerLink(c.booking_token),
          }),
          dedupeKey: `end:${s.id}:${s.storage_until}`,
          auto: true,
        })
        if ('ok' in r) {
          await d.from('tire_sets').update({ end_notified_for: s.storage_until }).eq('id', s.id)
          if (!r.skipped) out.storageEnd++
        }
      }
      if (s.needs_replacement && !s.replacement_notified_at) {
        const r = await sendCustomerMessage(companyId, {
          customer: c,
          setId: s.id,
          kind: 'replacement',
          body: T.msg.replacement({
            company,
            set: s.number,
            tread: treadText(s.tread_mm),
            link: customerLink(c.booking_token),
          }),
          dedupeKey: `replace:${s.id}:${today.slice(0, 7)}`,
          auto: true,
        })
        if ('ok' in r) {
          await d.from('tire_sets').update({ replacement_notified_at: new Date().toISOString() }).eq('id', s.id)
          if (!r.skipped) out.replacement++
        }
      }
    }
  }
  return out
}
