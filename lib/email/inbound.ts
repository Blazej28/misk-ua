import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { handleBookingEmail } from '@/lib/gcal/booking-mail'
import { isDemoCompany } from '@/lib/demo/guard'
import { saveWhatsAppDocument } from '@/lib/whatsapp/actions/document'
import { normalizeText, type WaContext } from '@/lib/whatsapp/router'
import { strongestMembership } from '@/lib/auth/company-access'
import { effectivePermissions } from '@/lib/team'
import { decryptPdf, isEncryptedPdf, pdfPasswordCandidates } from '@/lib/documents/pdf-password'
import { get as getBlob } from '@vercel/blob'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { summarizeSpreadsheet } from '@/lib/documents/spreadsheet-summary'
import { AI_SUMMARY_PREFIX, SPREADSHEET_MIME, saveOtherFile } from '@/lib/documents/save-other-file'
import { sendEmail, textToHtml } from './send'
import { loadEmailSignature } from './signature-server'
import {
  attachmentType,
  bareEmail,
  fromHeader,
  replySubject,
  inboxAddress,
  MAX_ATTACHMENT_BYTES,
  MAX_TNEF_BYTES,
  MAX_ATTACHMENTS,
  newInboxToken,
  defaultInboxCandidates,
  pickAttachments,
  tokensFromRecipients,
  validateCustomLocal,
  isSenderBlocked,
  normalizeBlockedSender,
  isUnknownBinary,
  mailReadableType,
  emailBodyText,
  type InboundAttachment,
} from './inbound-core'
import { safeErrorText } from '@/lib/security/safe-error'
import { isTnef, looksLikeTnefName, parseTnef, tnefFileMime } from '@/lib/files/tnef'
import { acceptedInboundDomains } from './inbound-core'
import { ourRecipients, parseMailAuth, quarantineReasons, scanFileBytes, type MailAuth } from './inbound-guard-core'
import { spamReasons } from './spam-core'
import {
  checkAddressProbing,
  globalBlockFor,
  notifySuperadmins,
  quarantineEmail,
  recentMailsFromSender,
  recordRejected,
} from './inbound-guard'

/**
 * Faktury z maila: mail przekazany na adres firmy (<nazwa-firmy>@pl.misk.work) przychodzi z Resend
 * (webhook /api/email/inbound). Załączniki PDF i zdjęcia zapisujemy w „Moich dokumentach” ze źródłem „email”
 * i odczytujemy jak zdjęcia faktur z WhatsAppa (AI → Faktury → Zakupy, duble pomijane). Nadawcy maila
 * nie da się potwierdzić, więc faktura zawsze czeka na opis fakturzystki (patrz photo-purchase.ts, „trusted”).
 */

export interface ReceivedEmailEvent {
  type: string
  data?: {
    email_id?: string
    from?: string
    to?: string[]
    cc?: string[]
    received_for?: string[]
    subject?: string
    message_id?: string
    attachments?: InboundAttachment[]
  }
}

export interface InboxLogRow {
  id: string
  created_at: string
  replied_at: string | null
  from_email: string | null
  subject: string | null
  attachments: number
  saved: number
  status: string
  /** Kiedy mail załatwiono (dodano do kosztów / odpowiedziano / odrzucono / załatwione); null = „do obróbki” */
  handled_at?: string | null
  handled_action?: string | null
  /** Pierwsze otwarcie „Podglądu” (null = nieotwarty, pogrubiony na liście) */
  opened_at?: string | null
}

export interface InboxAttachmentInfo {
  name: string
  size: number | null
  type: string
}

export interface InboxMessage extends InboxLogRow {
  body_text: string | null
  attachment_list: InboxAttachmentInfo[] | null
  note: string | null
  reply_text: string | null
  /** Pliki z tego maila zapisane w „Moich dokumentach” (do pobrania) */
  documents: InboxSavedDocument[]
}

export interface InboxSavedDocument {
  id: string
  file_name: string
  original_file_name: string | null
  file_url: string | null
  mime_type: string | null
  document_type: string | null
  ai_summary: string | null
  amount: number | null
  currency: string | null
  counterparty: string | null
  /** Faktura zakupowa w Zakupach utworzona z tego dokumentu */
  ksef_invoice_id: string | null
  duplicate_of: string | null
}

/** Jak załatwiono mail z dokumentami („do obróbki” → …). */
export const HANDLED_ACTIONS = ['cost', 'replied', 'rejected', 'done', 'auto', 'spam'] as const
export type HandledAction = (typeof HANDLED_ACTIONS)[number]

/** Opis dokumentu z maila: po nim rozpoznajemy pliki z danego maila („Podgląd”). */
export const emailDocDescription = (fromEmail: string, subject: string) =>
  `З листа від ${fromEmail || 'nieznanego nadawcy'}${subject ? `: ${subject}` : ''}`

/** Adres firmy do przekazywania faktur (tworzy go przy pierwszym otwarciu albo na życzenie od nowa). */
export async function companyInboxAddress(
  companyId: string,
  opts: { regenerate?: boolean } = {},
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('companies')
    .select('invoice_inbox_token, name')
    .eq('id', companyId)
    .maybeSingle()
  if (error) {
    // Baza bez migracji 105
    console.error('[email-inbox]', error.message)
    return null
  }
  const row = data as { invoice_inbox_token?: string | null; name?: string | null } | null
  let token = row?.invoice_inbox_token ?? null
  if (!token || opts.regenerate) {
    // Pierwszy adres: sama nazwa firmy, przy dublu z cyframi; „Nowy adres losowy”: nazwa + 6 losowych znaków
    const candidates = opts.regenerate
      ? Array.from({ length: 5 }, () => newInboxToken(row?.name))
      : defaultInboxCandidates(row?.name)
    for (const next of candidates) {
      const { error: upErr } = await supabase
        .from('companies')
        .update({ invoice_inbox_token: next })
        .eq('id', companyId)
      if (!upErr) {
        token = next
        break
      }
      console.error('[email-inbox] token:', upErr.message)
    }
  }
  return token ? inboxAddress(token) : null
}

/** Własny adres firmy wpisany przez właściciela (np. „kupcy”). Zajęty albo zarezerwowany → komunikat. */
export async function setCustomInboxAddress(
  companyId: string,
  wanted: string,
): Promise<{ address: string } | { error: string; status: number }> {
  const v = validateCustomLocal(wanted)
  if ('error' in v) return { error: v.error, status: 400 }
  const supabase = createServiceRoleClient()
  const { data: taken } = await supabase.from('companies').select('id').eq('invoice_inbox_token', v.local).maybeSingle()
  if (taken && String(taken.id) !== companyId)
    return { error: 'Ця адреса вже зайнята іншою компанією. Виберіть іншу.', status: 409 }
  const { error } = await supabase.from('companies').update({ invoice_inbox_token: v.local }).eq('id', companyId)
  if (error) {
    if (error.code === '23505') return { error: 'Ця адреса вже зайнята іншою компанією. Виберіть іншу.', status: 409 }
    return { error: 'Не вдалося зберегти адресу.', status: 500 }
  }
  return { address: inboxAddress(v.local) }
}

/** Maile ze „Spamu” firmy (zatrzymane przez filtr albo oznaczone przyciskiem „To spam”). */
export async function spamInboxLog(companyId: string, limit = 50): Promise<InboxLogRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select(
      'id, created_at, from_email, subject, attachments, saved, status, replied_at, handled_at, handled_action, opened_at',
    )
    .eq('company_id', companyId)
    .eq('handled_action', 'spam')
    .order('created_at', { ascending: false })
    .limit(limit)
  return error ? [] : ((data ?? []) as InboxLogRow[])
}

/** „Ostatnie maile” bez spamu (spam: spamInboxLog). */
export async function recentInboxLog(companyId: string, limit = 5): Promise<InboxLogRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select(
      'id, created_at, from_email, subject, attachments, saved, status, replied_at, handled_at, handled_action, opened_at',
    )
    .eq('company_id', companyId)
    .or('handled_action.is.null,handled_action.neq.spam')
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100))
  if (error) return []
  const rows = (data ?? []) as InboxLogRow[]
  // Mail „do obróbki”, którego wszystkie dokumenty są już w Zakupach (zatwierdzone / dodane) albo są dublami,
  // zmienia się sam na „załatwione” – także wstecznie, przy pierwszym wyświetleniu listy.
  const open = rows.filter(r => !r.handled_at && (r.status === 'saved' || r.status === 'no_attachments'))
  if (open.length) {
    await Promise.all(
      open.map(async r => {
        try {
          const settled =
            r.status === 'saved' ? await emailDocumentsSettled(companyId, r) : await sameEmailSettled(companyId, r)
          if (!settled) return
          const res = await markEmailHandled(companyId, r.id, 'auto', 'auto', { onlyIfOpen: true })
          if ('ok' in res) {
            r.handled_at = new Date().toISOString()
            r.handled_action = 'auto'
          }
        } catch (e) {
          console.error('[email-inbound] auto-załatwione:', (e as Error).message)
        }
      }),
    )
  }
  return rows
}

/** Temat bez „Fwd:/Re:/Odp:/PD:” i znaczników „[Firma]” – ten sam mail przesłany drugi raz ma ten sam temat. */
function baseSubject(subject: string | null): string {
  let t = String(subject ?? '')
  let prev = ''
  while (prev !== t) {
    prev = t
    t = t.replace(/^\s*(?:(?:fwd?|re|odp|pd|aw|wg|tr|vs|ответ|відп|пересл)\s*:|\[[^\]]*\])\s*/i, '')
  }
  return t.trim().toLowerCase()
}

/**
 * Wszystkie pliki z maila załatwione: faktura jest w Faktury → Zakupy (nie czeka jako szkic ze zdjęcia i nie jest odrzucona),
 * dokument zatwierdzony/zaksięgowany przez księgową albo to dubel dokumentu, który już jest w aplikacji.
 */
async function emailDocumentsSettled(
  companyId: string,
  msg: { created_at: string; from_email: string | null; subject: string | null },
): Promise<boolean> {
  const docs = await emailDocuments(companyId, msg)
  if (!docs.length) return false
  const { data, error } = await createServiceRoleClient()
    .from('documents')
    .select(
      'id, status, ksef_invoice_id, duplicate_of, ksef_invoice:ksef_imported_invoices!ksef_invoice_id(review_status, photo_review_status)',
    )
    .in(
      'id',
      docs.map(d => d.id),
    )
  if (error || !data || data.length !== docs.length) return false
  return (
    data as unknown as {
      status: string | null
      ksef_invoice_id: string | null
      duplicate_of: string | null
      ksef_invoice: { review_status: string | null; photo_review_status: string | null } | null
    }[]
  ).every(d => {
    if (d.duplicate_of) return true
    if (d.status === 'approved' || d.status === 'booked') return true
    const inv = d.ksef_invoice
    return !!d.ksef_invoice_id && !!inv && inv.review_status !== 'rejected' && inv.photo_review_status !== 'pending'
  })
}

/** Mail bez załączników (np. przesłany dalej drugi raz): załatwiony, gdy ten sam mail (temat) przyszedł wcześniej i jest załatwiony. */
async function sameEmailSettled(companyId: string, msg: InboxLogRow): Promise<boolean> {
  const base = baseSubject(msg.subject)
  if (!base) return false
  const { data } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select('id, created_at, from_email, subject, status, handled_at, handled_action')
    .eq('company_id', companyId)
    .neq('id', msg.id)
    .order('created_at', { ascending: false })
    .limit(200)
  const same = ((data ?? []) as InboxLogRow[]).filter(r => r.status === 'saved' && baseSubject(r.subject) === base)
  if (same.some(r => r.handled_at && r.handled_action !== 'rejected')) return true
  for (const r of same) if (!r.handled_at && (await emailDocumentsSettled(companyId, r))) return true
  return false
}

/** Zablokowani nadawcy firmy: pełne adresy i domeny („@bat.pl”). */
export async function blockedSenders(companyId: string): Promise<string[]> {
  const { data, error } = await createServiceRoleClient()
    .from('email_inbound_blocked')
    .select('sender')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
  if (error) return []
  return (data ?? []).map(r => String(r.sender))
}

/** Dodaje albo usuwa nadawcę z listy zablokowanych. */
export async function setSenderBlocked(
  companyId: string,
  value: string,
  blocked: boolean,
  by: string,
): Promise<{ sender: string } | { error: string; status: number }> {
  const v = normalizeBlockedSender(value)
  if ('error' in v) return { error: v.error, status: 400 }
  const supabase = createServiceRoleClient()
  const { error } = blocked
    ? await supabase
        .from('email_inbound_blocked')
        .upsert({ company_id: companyId, sender: v.sender, created_by: by }, { onConflict: 'company_id,sender' })
    : await supabase.from('email_inbound_blocked').delete().eq('company_id', companyId).eq('sender', v.sender)
  if (error) return { error: 'Не вдалося зберегти список заблокованих.', status: 500 }
  return { sender: v.sender }
}

async function resendGet<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.resend.com${path}`, {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Resend ${res.status}`)
  return (await res.json()) as T
}

/**
 * Czy nadawca jest potwierdzony przez serwer pocztowy (DMARC pass w Authentication-Results).
 * Sam nagłówek From można podrobić, więc bez tego nie traktujemy nadawcy jako członka firmy (F-1, przegląd 15.12).
 * Nagłówek Authentication-Results też może dopisać nadawca, dlatego:
 * - każdy wynik DMARC w nagłówkach musi być „pass” (podrobiony „pass” nie przykryje „fail” od naszego serwera),
 * - wynik „pass” musi dotyczyć domeny z adresu nadawcy (header.from).
 */
export function senderAuthenticated(headers: Record<string, unknown> | null | undefined, fromEmail: string): boolean {
  if (!headers) return false
  const raw = Object.entries(headers)
    .filter(([k]) => k.toLowerCase() === 'authentication-results')
    .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
    .map(v => String(v ?? ''))
  const results = raw.flatMap(v =>
    [...v.matchAll(/\bdmarc\s*=\s*([a-z]+)([^;]*)/gi)].map(m => ({
      result: m[1].toLowerCase(),
      from: /header\.from\s*=\s*([^\s;()]+)/i.exec(m[2])?.[1]?.toLowerCase() ?? '',
    })),
  )
  if (!results.length || results.some(r => r.result !== 'pass')) return false
  const domain = String(fromEmail ?? '')
    .toLowerCase()
    .split('@')[1]
    ?.trim()
  if (!domain) return false
  return results.some(r => r.from === domain)
}

async function emailSenderAuthenticated(emailId: string, fromEmail: string): Promise<boolean> {
  try {
    const e = await resendGet<{ headers?: Record<string, unknown> | null }>(`/emails/receiving/${emailId}`)
    return senderAuthenticated(e.headers, fromEmail)
  } catch {
    return false
  }
}

/**
 * Osoba, w imieniu której zapisujemy dokument: członek firmy z adresem nadawcy (tylko przy potwierdzonym
 * nadawcy – DMARC), a gdy go nie ma – najsilniejsza osoba firmy.
 */
async function uploaderFor(companyId: string, fromEmail: string, senderVerified: boolean) {
  const supabase = createServiceRoleClient()
  const { data: members } = await supabase
    .from('company_users')
    .select('user_id, role, permissions')
    .eq('company_id', companyId)
  const ids = [...new Set((members ?? []).map(m => String(m.user_id)))]
  if (!ids.length) return null
  const { data: users } = await supabase.from('users').select('id, name, email').in('id', ids)
  const byEmail = senderVerified
    ? (users ?? []).find(u => String(u.email ?? '').toLowerCase() === fromEmail)
    : undefined
  if (byEmail) {
    // Nadawca to członek firmy: polisę z maila dopisujemy do „Moje polisy”, jeśli ma dostęp do polis, pojazdów i leasingów
    const own = (members ?? []).filter(m => String(m.user_id) === String(byEmail.id))
    const fleet = own.some(m =>
      effectivePermissions(String(m.role), (m.permissions as string[] | null) ?? null).includes('fleet'),
    )
    return {
      id: String(byEmail.id),
      name: String(byEmail.name ?? ''),
      email: String(byEmail.email ?? ''),
      fleet,
      member: true,
    }
  }
  const top = strongestMembership((members ?? []).map(m => ({ role: String(m.role), user_id: String(m.user_id) })))
  const u = (users ?? []).find(x => String(x.id) === top?.user_id)
  // Nadawca spoza firmy: zapis na konto najsilniejszej osoby firmy, ale bez przenoszenia do jej innych firm (H-10)
  return u
    ? { id: String(u.id), name: String(u.name ?? ''), email: String(u.email ?? ''), fleet: false, member: false }
    : null
}

/** Obsługa zdarzenia „email.received”. Zwraca krótkie podsumowanie (do logów). */
export async function handleReceivedEmail(event: ReceivedEmailEvent): Promise<Record<string, unknown>> {
  const d = event.data ?? {}
  const emailId = String(d.email_id ?? '')
  if (event.type !== 'email.received' || !emailId) return { skipped: 'not email.received' }
  const recipients = [...(d.to ?? []), ...(d.cc ?? []), ...(d.received_for ?? [])]
  const tokens = tokensFromRecipients(recipients)
  const fromEmail = bareEmail(String(d.from ?? ''))
  const subject = String(d.subject ?? '').slice(0, 300)
  const ours = ourRecipients(recipients, acceptedInboundDomains())
  // Nadawca zablokowany dla wszystkich firm (np. automatycznie po zgadywaniu adresów) – tylko ślad w historii
  const globalBlock = await globalBlockFor(fromEmail)
  if (globalBlock) {
    await recordRejected({ emailId, fromEmail, recipients: ours, reason: 'blocked', subject, detail: globalBlock })
    return { skipped: `blocked globally (${globalBlock})` }
  }
  if (!tokens.length) {
    if (ours.length) {
      await recordRejected({ emailId, fromEmail, recipients: ours, reason: 'unknown_address', subject })
      await checkAddressProbing(fromEmail)
    }
    return { skipped: 'no company address' }
  }
  const supabase = createServiceRoleClient()
  const out: Record<string, unknown> = {}
  // Treść maila, lista załączników i nagłówki (SPF/DKIM/DMARC) – pobierane raz, dopiero gdy adres istnieje
  let fullP: ReturnType<typeof fetchEmailContent> | null = null
  const getFull = () => (fullP ??= fetchEmailContent(emailId))
  let recentP: Promise<number> | null = null
  const getRecent = () => (recentP ??= recentMailsFromSender(fromEmail))
  const unknown: string[] = []
  const failed: string[] = []

  for (const token of tokens) {
    const { data: company, error: companyErr } = await supabase
      .from('companies')
      .select('id, name, nip, regon, krs')
      .eq('invoice_inbox_token', token)
      .is('deleted_at', null)
      .maybeSingle()
    // Błąd bazy to nie „nieznany adres”: bez odrzucenia i bez karania nadawcy, całość ponowi cron (audyt PERF-10)
    if (companyErr) {
      failed.push(companyErr.message)
      continue
    }
    if (!company) {
      unknown.push(ours.find(a => a.split('@')[0].split('+')[0] === token) ?? token)
      out[token] = 'unknown address'
      continue
    }
    const companyId = String(company.id)
    if (await isDemoCompany(companyId)) {
      out[token] = 'demo'
      continue
    }
    // Zablokowany nadawca (Ustawienia → „Adres e-mail firmy”): mail pomijamy bez śladu na liście
    if (isSenderBlocked(fromEmail, await blockedSenders(companyId))) {
      out[token] = 'blocked sender'
      continue
    }
    const full = await getFull()
    // Kwarantanna: podejrzany mail czeka na decyzję administracji (/nimda/poczta), firma go jeszcze nie widzi
    const auth = parseMailAuth(full?.headers, fromEmail)
    const reasons = quarantineReasons({
      fromEmail,
      attachments: d.attachments ?? [],
      auth,
      recentFromSender: await getRecent(),
    })
    if (
      reasons.length &&
      (await quarantineEmail({
        emailId,
        companyId,
        companyName: String(company.name ?? ''),
        token,
        fromEmail,
        subject,
        messageId: d.message_id ? String(d.message_id) : null,
        reasons,
        auth: auth.known ? `SPF ${auth.spf}, DKIM ${auth.dkim}, DMARC ${auth.dmarc}` : 'brak nagłówka weryfikacji',
        body: full?.body ?? null,
        attachmentList: full?.attachments ?? null,
      }))
    ) {
      out[token] = { quarantine: reasons }
      continue
    }
    const spam = await spamVerdict({
      companyId,
      from: String(d.from ?? ''),
      fromEmail,
      subject,
      body: full?.body ?? null,
      auth,
    })
    const delivered = await deliverToCompany({
      company,
      emailId,
      fromEmail,
      subject,
      messageId: d.message_id ? String(d.message_id) : null,
      attachments: d.attachments ?? [],
      full,
      spam,
    }).catch(e => {
      failed.push((e as Error).message)
      return { error: (e as Error).message }
    })
    out[token] = delivered
  }
  if (unknown.length) {
    await recordRejected({ emailId, fromEmail, recipients: unknown, reason: 'unknown_address', subject })
    await checkAddressProbing(fromEmail)
  }
  // Firmy, które mail już mają, przy ponowieniu odpowiedzą „duplicate”
  if (failed.length) throw new Error(failed.join('; '))
  return out
}

/**
 * Czy mail idzie do „Spamu” firmy (powody; pusta lista = zwykły mail). Decyzje ludzi są ważniejsze od filtra:
 * nadawca, którego maila firma ostatnio oznaczyła „To spam”, trafia do spamu, a nadawca, któremu odpowiedziano,
 * którego dokument przyjęto albo przy którym kliknięto „To nie spam” – nigdy.
 */
async function spamVerdict(o: {
  companyId: string
  from: string
  fromEmail: string
  subject: string
  body: string | null
  auth: MailAuth
}): Promise<string[]> {
  const { data } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select('handled_action, handled_by')
    .eq('company_id', o.companyId)
    .eq('from_email', o.fromEmail)
    .in('handled_action', ['cost', 'replied', 'done', 'auto', 'spam', 'not_spam'])
    .order('created_at', { ascending: false })
    .limit(20)
  // Wcześniejszy wyrok samego filtra to nie decyzja człowieka
  const last = (data ?? []).find(r => !(r.handled_action === 'spam' && r.handled_by === 'auto'))
  if (last?.handled_action === 'spam') return ['wcześniejszy mail od tego nadawcy oznaczono jako spam']
  if (last) return []
  return spamReasons(o)
}

/** Zapis maila w firmie: lista „Ostatnie maile”, kalendarz (Booksy), załączniki i powiadomienie. */
async function deliverToCompany(o: {
  company: { id: unknown; name?: unknown; nip?: unknown; regon?: unknown; krs?: unknown }
  emailId: string
  fromEmail: string
  subject: string
  messageId: string | null
  attachments: InboundAttachment[]
  full: { body: string; attachments: InboxAttachmentInfo[] } | null
  /** Powody z filtra spamu: mail idzie do „Spamu” bez powiadomienia i bez zapisu plików */
  spam?: string[]
}): Promise<unknown> {
  const { company, emailId, fromEmail, subject, full } = o
  const companyId = String(company.id)
  const supabase = createServiceRoleClient()
  const wanted = pickAttachments(o.attachments)
  // Za duże załączniki nie trafiają do zapisu – ale użytkownik musi o nich wiedzieć (notatka przy mailu)
  const tooBig = o.attachments
    .filter(
      a => (a.size ?? 0) > (looksLikeTnefName(a.filename, a.content_type) ? MAX_TNEF_BYTES : MAX_ATTACHMENT_BYTES),
    )
    .map(
      a =>
        `❌ ${a.filename ?? 'файл'}: завеликий (ліміт ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} МБ) – додайте його в «Мої документи» → «Додати документ» (до 50 МБ)`,
    )
  const isSpam = !!o.spam?.length
  // Ten sam mail drugi raz (Resend ponawia webhook) – unikalny provider_id
  const { data: log, error: logErr } = await supabase
    .from('email_inbound_log')
    .insert({
      provider_id: `${emailId}:${companyId}`,
      company_id: companyId,
      from_email: fromEmail.slice(0, 300),
      message_id: o.messageId ? o.messageId.slice(0, 500) : null,
      subject,
      attachments: wanted.length,
      saved: 0,
      // „spam” = pliki czekają niepobrane; „To nie spam” pobiera je jak „Spróbuj ponownie”
      status: wanted.length ? (isSpam ? 'spam' : 'processing') : 'no_attachments',
      ...(isSpam
        ? {
            handled_at: new Date().toISOString(),
            handled_by: 'auto',
            handled_action: 'spam',
            note: `🛡️ Zatrzymany jako spam: ${o.spam!.join('; ')}`.slice(0, 4000),
          }
        : {}),
      ...(full ? { body_text: full.body, attachment_list: full.attachments } : {}),
    })
    .select('id')
    .single()
  if (logErr?.code === '23505') return 'duplicate'
  if (logErr || !log) throw new Error(`zapis maila: ${logErr?.message ?? 'brak wiersza'}`)
  if (isSpam) return { spam: o.spam }
  // Mail z systemu rezerwacji (np. Booksy): wizyta trafia sama do Kalendarza Google osób, które to włączyły
  const booking = await handleBookingEmail({
    companyId,
    logId: String(log.id),
    fromEmail,
    subject,
    body: full?.body ?? null,
  }).catch(e => {
    console.error('[email/inbound] kalendarz', (e as Error).message)
    return null
  })
  if (booking?.notes.length)
    await supabase
      .from('email_inbound_log')
      .update({ note: booking.notes.join('\n').slice(0, 4000) })
      .eq('id', log.id)
  if (booking?.handled && !wanted.length) {
    await markEmailHandled(companyId, String(log.id), 'auto', booking.userIds[0])
    return 'booking → calendar'
  }
  if (!wanted.length) {
    if (tooBig.length)
      await supabase
        .from('email_inbound_log')
        .update({ status: 'error', note: tooBig.join('\n') })
        .eq('id', log.id)
    await notifyNewEmail({ companyId, logId: String(log.id), fromEmail, subject, saved: 0, of: 0 })
    return 'no attachments'
  }

  const saved = await processAttachments({
    logId: String(log.id),
    emailId,
    company,
    fromEmail,
    subject,
    wanted,
    skipped: tooBig,
  })
  await notifyNewEmail({ companyId, logId: String(log.id), fromEmail, subject, saved, of: wanted.length })
  return { saved, of: wanted.length }
}

/**
 * „Wpuść” w /nimda/poczta: mail z kwarantanny trafia do firmy tak, jakby przyszedł teraz (lista „Ostatnie maile”,
 * zapis plików, powiadomienie – w `deliver`, które wywołujący uruchamia w tle). Skaner plików działa dalej – plik z wirusem nie zapisze się mimo „Wpuść”.
 * Resend trzyma maile kilka dni, więc starszego maila nie da się już wpuścić.
 */
export async function releaseQuarantinedEmail(
  id: string,
  adminId: string,
): Promise<{ ok: true; company: string; deliver: () => Promise<unknown> } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: q } = await supabase
    .from('email_inbound_quarantine')
    .select('id, email_id, company_id, from_email, subject, message_id, body_text, attachment_list, status')
    .eq('id', id)
    .maybeSingle()
  if (!q) return { error: 'Лист у карантині не знайдено.', status: 404 }
  if (q.status !== 'pending') return { error: 'Цей лист уже розглянуто.', status: 409 }
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip, regon, krs')
    .eq('id', String(q.company_id))
    .maybeSingle()
  if (!company) return { error: 'Компанії вже не існує.', status: 404 }
  let attachments: InboundAttachment[]
  try {
    const list = await resendGet<{ data: InboundAttachment[] }>(`/emails/receiving/${q.email_id}/attachments`)
    attachments = list.data ?? []
  } catch (e) {
    return {
      error: `Лист уже недоступний (${(e as Error).message}) – попросіть відправника надіслати ще раз.`,
      status: 502,
    }
  }
  const { error: upErr, count } = await supabase
    .from('email_inbound_quarantine')
    .update({ status: 'released', decided_at: new Date().toISOString(), decided_by: adminId }, { count: 'exact' })
    .eq('id', id)
    .eq('status', 'pending')
  if (upErr || !count) return { error: 'Цей лист уже розглянуто.', status: 409 }
  // Zapis plików i odczyt AI trwa – wywołujący uruchamia to w tle (after)
  const deliver = () =>
    deliverToCompany({
      company,
      emailId: String(q.email_id),
      fromEmail: String(q.from_email ?? ''),
      subject: String(q.subject ?? ''),
      messageId: (q.message_id as string | null) ?? null,
      attachments,
      full:
        q.body_text !== null
          ? { body: String(q.body_text), attachments: (q.attachment_list as InboxAttachmentInfo[] | null) ?? [] }
          : null,
    })
  return { ok: true, company: String(company.name ?? ''), deliver }
}

/** „Odrzuć” w /nimda/poczta: mail nie trafia do firmy; opcjonalnie blokada nadawcy dla wszystkich firm. */
export async function rejectQuarantinedEmail(
  id: string,
  adminId: string,
): Promise<{ ok: true; from: string } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: q, error } = await supabase
    .from('email_inbound_quarantine')
    .update({ status: 'rejected', decided_at: new Date().toISOString(), decided_by: adminId })
    .eq('id', id)
    .eq('status', 'pending')
    .select('email_id, from_email, token, subject, company_id, reasons')
    .maybeSingle()
  if (error) return { error: 'Не вдалося зберегти рішення.', status: 500 }
  if (!q) return { error: 'Цей лист уже розглянуто.', status: 409 }
  await recordRejected({
    emailId: String(q.email_id),
    fromEmail: String(q.from_email ?? ''),
    recipients: [String(q.token ?? '')],
    reason: 'quarantine_rejected',
    subject: (q.subject as string | null) ?? null,
    companyId: String(q.company_id),
    detail: ((q.reasons as string[] | null) ?? []).join('; '),
  })
  return { ok: true, from: String(q.from_email ?? '') }
}

/** Pobiera załączniki maila z Resend i zapisuje je jak dokumenty (Moje dokumenty → odczyt AI → Zakupy). Zwraca liczbę zapisanych. */
async function processAttachments(o: {
  logId: string
  emailId: string
  company: { id: unknown; name?: unknown; nip?: unknown; regon?: unknown; krs?: unknown }
  fromEmail: string
  subject: string
  wanted: InboundAttachment[]
  /** Hasło do PDF wpisane przez użytkownika przy mailu (nie jest zapisywane) */
  password?: string
  /** Notatki o pominiętych załącznikach (np. za duże) */
  skipped?: string[]
}): Promise<number> {
  const companyId = String(o.company.id)
  const { emailId, fromEmail, subject, wanted } = o
  const company = o.company
  const supabase = createServiceRoleClient()
  const user = await uploaderFor(companyId, fromEmail, await emailSenderAuthenticated(emailId, fromEmail))
  if (!user) {
    await supabase
      .from('email_inbound_log')
      .update({ status: 'error', note: 'Firma nie ma użytkowników' })
      .eq('id', o.logId)
    return 0
  }
  const text = emailDocDescription(fromEmail, subject)
  const ctx: WaContext = {
    text,
    normalized: normalizeText(text),
    media: [],
    phone: '',
    messageId: null,
    user: { id: user.id, name: user.name, email: user.email },
    company: { id: companyId, name: String(company.name ?? ''), nip: (company.nip as string | null) ?? null },
    role: null,
    // Tylko zapis dokumentu i odczyt faktury; bez szkiców sprzedaży z pytaniami na WhatsAppie i bez wyciągów.
    // Polisa trafia też do „Moje polisy”, gdy nadawca ma dostęp do polis, pojazdów i leasingów.
    permissions: user.fleet ? ['documents', 'fleet'] : ['documents'],
    companies: [],
    // Dokument z maila zawsze zostaje w firmie skrzynki: nadawcę i NIP z załącznika łatwo podrobić (F-1).
    // Przeniesienie do innej firmy osoby – ręcznie w Moich dokumentach (⋯ → przeniesienie).
    stayInCompany: true,
  }

  let saved = 0
  let locked = 0
  const notes: string[] = [...(o.skipped ?? [])]
  // PDF z hasłem: najpierw hasło od użytkownika, potem typowe hasła z danych firmy (np. ostatnie 4 cyfry NIP)
  const passwords = [...(o.password ? [o.password] : []), ...pdfPasswordCandidates(company)]
  try {
    const list = await resendGet<{ data: (InboundAttachment & { download_url?: string })[] }>(
      `/emails/receiving/${emailId}/attachments`,
    )
    const byId = new Map((list.data ?? []).map(a => [a.id, a]))
    // Jeden plik (załącznik albo plik z winmail.dat): skaner, odczyt AI albo zapis jako „inne”
    let seq = 0
    const one = async (a: Pick<InboundAttachment, 'filename' | 'content_type'>, input: Uint8Array) => {
      let bytes = input
      try {
        // Skaner: PDF ze skryptem, Office z makrami, program albo ZIP z programem – nie zapisujemy (ochrona poczty)
        const threat = scanFileBytes(a.filename ?? '', bytes)
        if (threat) {
          notes.push(`🛡️ ${threat} – файл зупинено з міркувань безпеки, не збережено`)
          await recordRejected({
            emailId,
            fromEmail,
            recipients: [String(company.name ?? companyId)],
            reason: 'dangerous_file',
            subject,
            companyId,
            detail: threat,
          })
          await notifySuperadmins(
            'Poczta: zatrzymano niebezpieczny plik',
            `${String(company.name ?? '')}: ${threat}`.slice(0, 200),
            `email-guard-file-${emailId}`,
          )
          return
        }
        // Typ z zawartości: PDF / zdjęcie / e-faktura XML także, gdy nadawca podał „octet-stream” albo nazwę bez rozszerzenia
        const readType = mailReadableType(a, bytes)
        if (!readType && isUnknownBinary(a)) {
          notes.push(`⏭️ ${a.filename ?? 'plik'}: невідомий формат файлу – пропущено`)
          return
        }
        // Excel, Word, CSV…: tylko zapis w „Moich dokumentach” (dokument „inne”), bez odczytu AI
        if (!readType) {
          const { line } = await saveOtherFile({
            companyId,
            userId: user.id,
            bytes,
            contentType: attachmentType(a),
            fileName: a.filename || 'plik',
            note: text,
            source: 'email',
          })
          if (!line.startsWith('❌')) saved++
          notes.push(line)
          return
        }
        if (readType === 'application/pdf' && isEncryptedPdf(bytes)) {
          const plain = await decryptPdf(bytes, passwords)
          if (!plain) {
            locked++
            notes.push(`🔒 ${a.filename ?? 'plik'}: PDF захищено паролем – введіть пароль біля листа`)
            return
          }
          bytes = plain
          notes.push(`🔓 ${a.filename ?? 'plik'}: PDF відкрито паролем`)
        }
        const line = await saveWhatsAppDocument(
          ctx,
          {
            bytes,
            contentType: readType,
            fileName: a.filename || (readType === 'application/xml' ? 'faktura.xml' : 'faktura.pdf'),
            storedUrl: '',
            originalName: a.filename ?? null,
          },
          seq++,
          { source: 'email', skipProtocol: true, startedAt: Date.now() },
        )
        if (!line.startsWith('❌')) saved++
        notes.push(line)
      } catch (e) {
        notes.push(`❌ ${a.filename ?? 'plik'}: ${(e as Error).message}`)
      }
    }
    for (let i = 0; i < wanted.length; i++) {
      const a = byId.get(wanted[i].id)
      if (!a?.download_url) {
        notes.push(
          `❌ ${wanted[i].filename ?? 'файл'}: не вдалося завантажити вкладення з пошти – натисніть «Спробувати ще раз» біля листа`,
        )
        continue
      }
      try {
        const res = await fetch(a.download_url, { signal: AbortSignal.timeout(30_000) })
        if (!res.ok) throw new Error(`pobieranie ${res.status}`)
        const bytes: Uint8Array = new Uint8Array(await res.arrayBuffer())
        // winmail.dat z Outlooka: rozpakowujemy, a każdy plik ze środka idzie dalej jak zwykły załącznik
        const tnef = isTnef(bytes) && bytes.length <= MAX_TNEF_BYTES ? parseTnef(bytes) : null
        if (tnef) {
          const inner = tnef.files.filter(f => !f.inline)
          notes.push(
            `📦 ${a.filename ?? 'winmail.dat'}: mail z Outlooka – rozpakowano ${inner.length} ${inner.length === 1 ? 'plik' : 'pliki/plików'}`,
          )
          for (const f of inner.slice(0, MAX_ATTACHMENTS * 3)) {
            if (f.bytes.length > MAX_ATTACHMENT_BYTES) {
              notes.push(
                `❌ ${f.name}: завеликий (ліміт ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} МБ) – додайте його в «Мої документи» → «Додати документ» (до 50 МБ)`,
              )
              continue
            }
            await one({ filename: f.name, content_type: tnefFileMime(f) }, f.bytes)
          }
          continue
        }
        if (bytes.length > MAX_ATTACHMENT_BYTES) {
          notes.push(
            `❌ ${a.filename ?? 'файл'}: завеликий (ліміт ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} МБ) – додайте його в «Мої документи» → «Додати документ» (до 50 МБ)`,
          )
          continue
        }
        await one(a, bytes)
      } catch (e) {
        notes.push(`❌ ${a.filename ?? 'plik'}: ${(e as Error).message}`)
      }
    }
  } catch (e) {
    notes.push(`❌ ${(e as Error).message}`)
  }
  await supabase
    .from('email_inbound_log')
    .update({ saved, status: saved ? 'saved' : locked ? 'locked' : 'error', note: notes.join('\n').slice(0, 4000) })
    .eq('id', o.logId)
  return saved
}

/** Treść maila i lista wszystkich załączników z Resend (do podglądu). Null, gdy Resend nie odpowie. */
async function fetchEmailContent(emailId: string): Promise<{
  body: string
  attachments: InboxAttachmentInfo[]
  headers: Record<string, unknown> | null
} | null> {
  try {
    const e = await resendGet<{
      text?: string | null
      html?: string | null
      attachments?: InboundAttachment[]
      headers?: Record<string, unknown> | null
    }>(`/emails/receiving/${emailId}`)
    return {
      headers: e.headers ?? null,
      body: emailBodyText(e),
      attachments: (e.attachments ?? [])
        .filter(
          a =>
            !(a.content_disposition === 'inline' && attachmentType(a).startsWith('image/') && (a.size ?? 0) < 30_000),
        )
        .slice(0, 50)
        .map(a => ({
          name: String(a.filename ?? 'plik').slice(0, 200),
          size: a.size ?? null,
          type: attachmentType(a),
        })),
    }
  } catch (e) {
    console.error('[email-inbound] treść maila:', (e as Error).message)
    return null
  }
}

/**
 * Dzwonek (i push) o nowym mailu na adres firmy: Właściciel, Administrator i osoby z dostępem do dokumentów albo faktur
 * (np. fakturzystka). Treść mówi, co rozpoznano i co zrobić; kliknięcie otwiera podgląd maila z przyciskami
 * „Dodaj do kosztów”, „Odpowiedz”, „Odrzuć”, „Załatwione”.
 */
async function notifyNewEmail(o: {
  companyId: string
  logId: string
  fromEmail: string
  subject: string
  saved: number
  of: number
}) {
  const supabase = createServiceRoleClient()
  const { data: log } = await supabase.from('email_inbound_log').select('note').eq('id', o.logId).maybeSingle()
  const found = String(log?.note ?? '')
    .split('\n')
    .filter(l => /^(✅|🧾|📝|⚠️|🔒|❌|♻️|🛡️)/.test(l.trim()))
    .slice(0, 4)
    .join('\n')
  const files = o.of
    ? found || `Zapisano ${o.saved} z ${o.of} w Moich dokumentach.`
    : 'Без вкладень – дивіться текст листа.'
  const title = `Новий e-mail до опрацювання від ${o.fromEmail || 'nieznanego nadawcy'}`.slice(0, 200)
  const body = [
    o.subject ? `„${o.subject}”` : null,
    files,
    'Відкрийте і виберіть: додати до витрат, відповісти, відхилити або позначити опрацьованим.',
  ]
    .filter(Boolean)
    .join('\n')
  const link = `/client/documents?email=${o.logId}`
  const { error } = await supabase.from('client_notifications').insert({
    company_id: o.companyId,
    title,
    body,
    type: 'document_received',
    status: 'unread',
    metadata: { kind: 'email_received', email_log_id: o.logId, link },
  })
  if (error) console.error('[email-inbound] powiadomienie:', error.message)
  // Push na telefon / przeglądarkę: Właściciel, Administrator i fakturzystka (dostęp do faktur albo dokumentów)
  try {
    const { data: members } = await supabase
      .from('company_users')
      .select('user_id, role, permissions')
      .eq('company_id', o.companyId)
    const { effectivePermissions } = await import('@/lib/team')
    const ids = [
      ...new Set(
        (members ?? [])
          .filter(m => {
            const role = String(m.role)
            if (role === 'company_owner' || role === 'company_admin') return true
            if (role === 'accountant' || role === 'accountant_admin') return false
            const perms = effectivePermissions(role, (m.permissions as string[] | null) ?? null)
            return perms.includes('invoices') || perms.includes('documents')
          })
          .map(m => String(m.user_id)),
      ),
    ]
    const { sendPushToUser } = await import('@/lib/push/send')
    await Promise.all(
      ids.map(id =>
        sendPushToUser(id, {
          title,
          body: body.split('\n')[1] ?? title,
          url: link,
          companyId: o.companyId,
          tag: `email-${o.logId}`,
        }).catch(() => 0),
      ),
    )
  } catch (e) {
    console.error('[email-inbound] push:', (e as Error).message)
  }
}

/** Mail załatwiony: zapisuje kto i jak, a powiadomienie w dzwonku o tym mailu oznacza jako przeczytane. */
export async function markEmailHandled(
  companyId: string,
  logId: string,
  action: HandledAction | 'not_spam' | null,
  userId: string,
  opts: { onlyIfOpen?: boolean } = {},
) {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('email_inbound_log')
    .update(
      action === 'not_spam'
        ? // Wraca „do obróbki”; ślad zostaje, żeby kolejne maile od tego nadawcy omijały filtr
          { handled_at: null, handled_by: userId, handled_action: 'not_spam', note: null }
        : action
          ? { handled_at: new Date().toISOString(), handled_by: userId, handled_action: action }
          : { handled_at: null, handled_by: null, handled_action: null },
    )
    .eq('id', logId)
    .eq('company_id', companyId)
  if (opts.onlyIfOpen) q = q.is('handled_at', null)
  const { error } = await q
  if (error) return { error: safeErrorText(error.message) }
  if (action && action !== 'not_spam') {
    await supabase
      .from('client_notifications')
      .update({ status: 'read' })
      .eq('company_id', companyId)
      .eq('status', 'unread')
      .eq('metadata->>email_log_id', logId)
  }
  return { ok: true as const }
}

/**
 * „Usuń” przy mailu na liście „Ostatnie maile”: usuwa sam wpis maila (temat, treść, status) i jego powiadomienia w dzwonku.
 * Pliki zapisane z maila zostają w Moich dokumentach, a faktury dodane z niego do kosztów zostają w Faktury → Zakupy.
 */
export async function deleteInboundEmail(companyId: string, logId: string) {
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('email_inbound_log').delete().eq('id', logId).eq('company_id', companyId)
  if (error) return { error: safeErrorText(error.message) }
  await supabase.from('client_notifications').delete().eq('company_id', companyId).eq('metadata->>email_log_id', logId)
  return { ok: true as const }
}

/**
 * „Dodaj do kosztów” przy dokumencie z maila (np. nota odsetkowa, faktura, paragon): dokument staje się dokumentem zakupu,
 * AI czyta pozycje i dodaje go do Faktury → Zakupy z oznaczeniem „z maila – do obróbki” (do opisu przez fakturzystkę).
 */
export async function emailDocumentToCost(
  companyId: string,
  logId: string,
  documentId: string,
  userId: string,
): Promise<{ invoiceId: string } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: d } = await supabase
    .from('documents')
    .select('id, document_type, source, ksef_invoice_id, duplicate_of, mime_type')
    .eq('id', documentId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!d || d.source !== 'email') return { error: 'Документ не знайдено.', status: 404 }
  if (d.ksef_invoice_id) {
    await markEmailHandled(companyId, logId, 'cost', userId)
    return { invoiceId: String(d.ksef_invoice_id) }
  }
  if (d.duplicate_of) return { error: 'Цей документ уже є в застосунку (дублікат).', status: 409 }
  if (
    !['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/xml', 'text/xml'].includes(
      String(d.mime_type),
    )
  ) {
    return { error: 'До витрат можна додати PDF, фото або електронний рахунок XML.', status: 400 }
  }
  if (d.document_type === 'sales_invoice')
    return { error: 'Це рахунок продажу – відкрийте його в «Рахунки → Продажі».', status: 400 }
  if (d.document_type !== 'cost_invoice' && d.document_type !== 'receipt') {
    await supabase.from('documents').update({ document_type: 'cost_invoice' }).eq('id', documentId)
  }
  const { promotePhotoPurchase } = await import('@/lib/documents/photo-purchase')
  const r = await promotePhotoPurchase(documentId, { force: true })
  let invoiceId: string | null = r.ok ? r.invoiceId : null
  if (!invoiceId) {
    const { data: again } = await supabase
      .from('documents')
      .select('ksef_invoice_id')
      .eq('id', documentId)
      .maybeSingle()
    invoiceId = (again?.ksef_invoice_id as string | null) ?? null
  }
  if (!invoiceId) return { error: r.ok ? 'Не вдалося додати до витрат.' : r.error, status: 422 }
  await markEmailHandled(companyId, logId, 'cost', userId)
  return { invoiceId }
}

/** „Podgląd” maila: treść, załączniki i co z nimi zrobiliśmy. Starsze maile bez zapisanej treści pobiera z Resend. */
export async function inboundMessage(companyId: string, logId: string, peek = false): Promise<InboxMessage | null> {
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('email_inbound_log')
    .select(
      'id, created_at, from_email, subject, attachments, saved, status, replied_at, handled_at, handled_action, note, reply_text, body_text, attachment_list, provider_id',
    )
    .eq('id', logId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!row) return null
  const { provider_id, ...msg } = row as InboxMessage & { provider_id: string | null }
  if (msg.body_text === null) {
    const full = await fetchEmailContent(String(provider_id ?? '').split(':')[0])
    if (full) {
      msg.body_text = full.body
      msg.attachment_list = full.attachments
      await supabase
        .from('email_inbound_log')
        .update({ body_text: full.body, attachment_list: full.attachments })
        .eq('id', logId)
    }
  }
  msg.documents = await emailDocuments(companyId, msg)
  if (peek) return msg
  // Pierwsze otwarcie „Podglądu”: na liście „Ostatnie maile” mail przestaje być pogrubiony (dla całej firmy).
  await supabase
    .from('email_inbound_log')
    .update({ opened_at: new Date().toISOString() })
    .eq('id', logId)
    .is('opened_at', null)
  return msg
}

/** Pliki zapisane z tego maila: źródło „email”, opis „Z maila od …”, dodane po odebraniu maila. */
async function emailDocuments(
  companyId: string,
  msg: { created_at: string; from_email: string | null; subject: string | null },
): Promise<InboxSavedDocument[]> {
  const desc = emailDocDescription(String(msg.from_email ?? ''), String(msg.subject ?? ''))
  const { data } = await createServiceRoleClient()
    .from('documents')
    .select(
      'id, file_name, original_file_name, file_url, mime_type, document_type, description, amount, currency, counterparty, ksef_invoice_id, duplicate_of',
    )
    .eq('company_id', companyId)
    .eq('source', 'email')
    .gte('created_at', new Date(new Date(msg.created_at).getTime() - 60_000).toISOString())
    .order('created_at', { ascending: true })
    .limit(100)
  return (data ?? [])
    .filter(d => {
      const t = String(d.description ?? '')
      return t === desc || t.startsWith(desc + '\n')
    })
    .slice(0, 20)
    .map(d => {
      const t = String(d.description ?? '')
      const i = t.indexOf(AI_SUMMARY_PREFIX)
      return {
        id: String(d.id),
        file_name: String(d.file_name ?? ''),
        original_file_name: (d.original_file_name as string | null) ?? null,
        file_url: (d.file_url as string | null) ?? null,
        mime_type: (d.mime_type as string | null) ?? null,
        document_type: (d.document_type as string | null) ?? null,
        ai_summary: i >= 0 ? t.slice(i + AI_SUMMARY_PREFIX.length) : null,
        amount: d.amount === null || d.amount === undefined ? null : Number(d.amount),
        currency: (d.currency as string | null) ?? null,
        counterparty: (d.counterparty as string | null) ?? null,
        ksef_invoice_id: (d.ksef_invoice_id as string | null) ?? null,
        duplicate_of: (d.duplicate_of as string | null) ?? null,
      }
    })
}

/** „Odczytaj AI” przy Excelu/CSV zapisanym z maila: AI opisuje arkusz i dopisuje opis do dokumentu. */
export async function summarizeEmailDocument(
  companyId: string,
  documentId: string,
): Promise<{ summary: string } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: d } = await supabase
    .from('documents')
    .select('id, file_path, file_name, mime_type, description, source')
    .eq('id', documentId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!d || d.source !== 'email') return { error: 'Документ не знайдено.', status: 404 }
  if (!SPREADSHEET_MIME.includes(String(d.mime_type)))
    return { error: 'AI czyta tu tylko arkusze Excel (.xlsx) i CSV.', status: 400 }
  const file = await getBlob(String(d.file_path), { access: 'private' }).catch(() => null)
  if (!file || file.statusCode !== 200 || !file.stream) return { error: 'Не вдалося відкрити файл.', status: 500 }
  const bytes = new Uint8Array(await new Response(file.stream).arrayBuffer())
  const summary = await summarizeSpreadsheet({
    bytes,
    mime: String(d.mime_type),
    fileName: String(d.file_name ?? 'arkusz'),
    companyId,
  })
  if (!summary) return { error: 'AI не змогла прочитати цю таблицю.', status: 422 }
  const base = String(d.description ?? '').split(AI_SUMMARY_PREFIX)[0]
  await supabase
    .from('documents')
    .update({ description: (base + AI_SUMMARY_PREFIX + summary).slice(0, 5000) })
    .eq('id', documentId)
  return { summary }
}

/** Odczyt załączników „w trakcie” dłużej niż tyle uznajemy za przerwany. */
const INBOUND_STUCK_AFTER_MS = 10 * 60_000
const INBOUND_MAX_RESUMES = 3

/**
 * Cron (audyt architektury 20.12.2026 A-08): maile, których odczyt załączników przerwał się po odpowiedzi webhooka
 * (status „w trakcie” dłużej niż 10 min), są odczytywane ponownie – najwyżej 3 razy, z maili z ostatnich 3 dni
 * (Resend trzyma odebrane maile kilka dni). Ten sam plik nie zapisuje się drugi raz (rozpoznanie po treści pliku).
 */
export async function resumeStuckInboundEmails(deadline: number, now = Date.now()) {
  const supabase = createServiceRoleClient()
  const out = { resumed: 0, gaveUp: 0 }
  const { data, error } = await supabase
    .from('email_inbound_log')
    .select('id, company_id, resume_count')
    .eq('status', 'processing')
    .lt('created_at', new Date(now - INBOUND_STUCK_AFTER_MS).toISOString())
    .gt('created_at', new Date(now - 3 * 86_400_000).toISOString())
    .order('created_at')
    .limit(10)
  if (error) {
    if (/resume_count|schema cache/.test(error.message)) return { ...out, skipped: 'brak migracji 468' }
    throw new Error(`Poczta – wznawianie: ${error.message}`)
  }
  for (const r of data ?? []) {
    if (Date.now() > deadline) break
    const n = Number(r.resume_count ?? 0)
    if (n >= INBOUND_MAX_RESUMES) {
      await supabase
        .from('email_inbound_log')
        .update({
          status: 'error',
          note: 'Читання вкладень переривалося кілька разів – натисніть «Спробувати ще раз» біля листа або додайте файл вручну.',
        })
        .eq('id', r.id)
        .eq('status', 'processing')
      out.gaveUp++
      continue
    }
    // Warunkowe przejęcie: równoległy cron nie odczyta tego samego maila drugi raz
    const { data: took } = await supabase
      .from('email_inbound_log')
      .update({ resume_count: n + 1 })
      .eq('id', r.id)
      .eq('status', 'processing')
      .eq('resume_count', n)
      .select('id')
    if (!took?.length) continue
    const res = await retryInboundEmail(String(r.company_id), String(r.id)).catch(e => ({
      error: (e as Error).message,
      status: 500,
    }))
    if ('error' in res) console.error('[email/inbound] wznowienie', r.id, res.error)
    else out.resumed++
  }
  return out
}

/**
 * „Spróbuj ponownie” przy mailu z błędem (np. Resend odmówił pobrania załącznika): pobiera załączniki jeszcze raz.
 * Resend trzyma odebrane maile przez kilka dni, więc działa tylko dla świeżych maili.
 */
export async function retryInboundEmail(
  companyId: string,
  logId: string,
  password?: string,
): Promise<{ saved: number; of: number } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('email_inbound_log')
    .select('id, company_id, provider_id, from_email, subject, status, created_at')
    .eq('id', logId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!row) return { error: 'Лист не знайдено.', status: 404 }
  // „W trakcie” dłużej niż 10 min = odczyt przerwany (funkcja ubita po odpowiedzi webhooka) – można ponowić (A-08)
  const stuck =
    row.status === 'processing' && Date.now() - Date.parse(String(row.created_at ?? '')) > INBOUND_STUCK_AFTER_MS
  if (
    row.status !== 'error' &&
    row.status !== 'locked' &&
    row.status !== 'no_attachments' &&
    row.status !== 'spam' &&
    !stuck
  )
    return {
      error:
        row.status === 'processing'
          ? 'Цей лист саме читається. Спробуйте за кілька хвилин.'
          : 'Цей лист не потребує повторного читання.',
      status: 400,
    }
  const emailId = String(row.provider_id ?? '').split(':')[0]
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip, regon, krs')
    .eq('id', companyId)
    .maybeSingle()
  if (!emailId || !company) return { error: 'Немає даних листа.', status: 400 }
  let wanted: InboundAttachment[]
  try {
    const list = await resendGet<{ data: InboundAttachment[] }>(`/emails/receiving/${emailId}/attachments`)
    wanted = pickAttachments(list.data ?? [])
  } catch (e) {
    return { error: `Не вдалося отримати лист (${(e as Error).message}).`, status: 502 }
  }
  if (!wanted.length) {
    await supabase.from('email_inbound_log').update({ status: 'no_attachments', attachments: 0 }).eq('id', logId)
    return { saved: 0, of: 0 }
  }
  await supabase.from('email_inbound_log').update({ status: 'processing', attachments: wanted.length }).eq('id', logId)
  const saved = await processAttachments({
    logId,
    emailId,
    company,
    fromEmail: String(row.from_email ?? ''),
    subject: String(row.subject ?? ''),
    wanted,
    password: password?.trim() || undefined,
  })
  return { saved, of: wanted.length }
}

/**
 * „Odpowiedz” przy odebranym mailu: wiadomość idzie TYLKO do nadawcy tego maila (nie da się wpisać innego adresata),
 * z adresu firmy do faktur, z Reply-To na osobę, która odpisuje. Nagłówki In-Reply-To / References trzymają wątek.
 */
export async function replyToInboundEmail(o: {
  companyId: string
  logId: string
  text: string
  user: { id: string; name: string; email: string }
  /** Czyja stopka: id osoby (domyślnie ta, która odpisuje), 'none' = prosta stopka „imię, firma”. Trasa sprawdza uprawnienia. */
  signatureUserId?: string | null
}): Promise<{ ok: true } | { error: string; status: number }> {
  const text = o.text.trim()
  if (text.length < 2) return { error: 'Введіть текст відповіді.', status: 400 }
  if (text.length > 5000) return { error: 'Відповідь може мати щонайбільше 5000 символів.', status: 400 }
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('email_inbound_log')
    .select('id, company_id, from_email, subject, message_id, body_text, created_at')
    .eq('id', o.logId)
    .eq('company_id', o.companyId)
    .maybeSingle()
  const to = String(row?.from_email ?? '')
  if (!row || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to))
    return { error: 'Лист не знайдено або відправник не має правильної адреси.', status: 404 }
  const address = await companyInboxAddress(o.companyId)
  if (!address) return { error: 'Компанія не має адреси для рахунків.', status: 400 }
  const { data: company } = await supabase.from('companies').select('name').eq('id', o.companyId).maybeSingle()
  const companyName = String(company?.name ?? '')
  // Stopka osoby z Ustawień („Stopki maili pracowników”), a bez niej prosta stopka „imię, firma”
  const custom =
    o.signatureUserId === 'none' ? null : await loadEmailSignature(o.companyId, o.signatureUserId || o.user.id)
  // Kolejność jak w Gmailu/Outlooku: treść → stopka → cytowany oryginał (data, nadawca, treść)
  const q = quoteOriginal({
    from: to,
    subject: row.subject as string | null,
    body: row.body_text as string | null,
    at: row.created_at as string | null,
  })
  const signature = custom ? `\n\n${custom.text}` : `\n\n--\n${o.user.name}${companyName ? `, ${companyName}` : ''}`
  const body = text + signature + q.text
  const html = `${textToHtml(text)}${custom ? custom.html : textToHtml(signature.trim())}${q.html}`
  const mid = row.message_id ? String(row.message_id) : null
  const r = await sendEmail({
    from: fromHeader(companyName || 'Faktury', address),
    to: [to],
    replyTo: o.user.email || null,
    subject: replySubject(row.subject as string | null),
    html,
    text: body,
    headers: mid ? { 'In-Reply-To': mid, References: mid } : undefined,
  })
  if ('error' in r) return { error: r.error, status: 502 }
  await supabase
    .from('email_inbound_log')
    .update({ replied_at: new Date().toISOString(), replied_by: o.user.id, reply_text: text })
    .eq('id', row.id)
  await markEmailHandled(String(row.company_id), String(row.id), 'replied', o.user.id, { onlyIfOpen: true })
  return { ok: true }
}

const escHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Cytat odebranego maila pod odpowiedzią: „W dniu … <nadawca> napisał(a):” i treść (jak „Odpowiedz” w Gmailu). */
export function quoteOriginal(o: { from: string; subject: string | null; body: string | null; at: string | null }): {
  text: string
  html: string
} {
  const when = o.at
    ? new Date(o.at).toLocaleString(APP_LOCALE, {
        timeZone: APP_TIME_ZONE,
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
  const head = `${when ? `${when} ` : ''}${o.from} пише:`
  let body = (o.body ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (body.length > 4000) body = body.slice(0, 4000).trimEnd() + ' …'
  if (!body) body = o.subject ? `Тема: ${o.subject}` : ''
  const text = `\n\n${head}\n${body
    .split('\n')
    .map(l => `> ${l}`)
    .join('\n')}`
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#555;margin-top:22px;max-width:600px">` +
    `<div style="margin-bottom:6px">${escHtml(head)}</div>` +
    `<blockquote style="margin:0 0 0 4px;padding:0 0 0 12px;border-left:2px solid #ccc;color:#555">${escHtml(body).replace(/\n/g, '<br>')}</blockquote></div>`
  return { text, html }
}
