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
  newInboxToken,
  defaultInboxCandidates,
  pickAttachments,
  tokensFromRecipients,
  validateCustomLocal,
  isSenderBlocked,
  normalizeBlockedSender,
  isReadableByAi,
  emailBodyText,
  type InboundAttachment,
} from './inbound-core'

/**
 * Faktury z maila: mail przekazany na adres firmy (<nazwa-firmy>@dokumenty.mojasuperksiegowa.pl) przychodzi z Resend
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
export const HANDLED_ACTIONS = ['cost', 'replied', 'rejected', 'done', 'auto'] as const
export type HandledAction = (typeof HANDLED_ACTIONS)[number]

/** Opis dokumentu z maila: po nim rozpoznajemy pliki z danego maila („Podgląd”). */
export const emailDocDescription = (fromEmail: string, subject: string) => `Z maila od ${fromEmail || 'nieznanego nadawcy'}${subject ? `: ${subject}` : ''}`

/** Adres firmy do przekazywania faktur (tworzy go przy pierwszym otwarciu albo na życzenie od nowa). */
export async function companyInboxAddress(companyId: string, opts: { regenerate?: boolean } = {}): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('companies').select('invoice_inbox_token, name').eq('id', companyId).maybeSingle()
  if (error) {
    // Baza bez migracji 105
    console.error('[email-inbox]', error.message)
    return null
  }
  const row = data as { invoice_inbox_token?: string | null; name?: string | null } | null
  let token = row?.invoice_inbox_token ?? null
  if (!token || opts.regenerate) {
    // Pierwszy adres: sama nazwa firmy, przy dublu z cyframi; „Nowy adres losowy”: nazwa + 6 losowych znaków
    const candidates = opts.regenerate ? Array.from({ length: 5 }, () => newInboxToken(row?.name)) : defaultInboxCandidates(row?.name)
    for (const next of candidates) {
      const { error: upErr } = await supabase.from('companies').update({ invoice_inbox_token: next }).eq('id', companyId)
      if (!upErr) {
        token = next
        break
      }
      console.error('[email-inbox] token:', upErr.message)
    }
  }
  return token ? inboxAddress(token) : null
}

/** Własny adres firmy wpisany przez właściciela (np. „fachowcy”). Zajęty albo zarezerwowany → komunikat. */
export async function setCustomInboxAddress(companyId: string, wanted: string): Promise<{ address: string } | { error: string; status: number }> {
  const v = validateCustomLocal(wanted)
  if ('error' in v) return { error: v.error, status: 400 }
  const supabase = createServiceRoleClient()
  const { data: taken } = await supabase.from('companies').select('id').eq('invoice_inbox_token', v.local).maybeSingle()
  if (taken && String(taken.id) !== companyId) return { error: 'Ten adres jest już zajęty przez inną firmę. Wybierz inny.', status: 409 }
  const { error } = await supabase.from('companies').update({ invoice_inbox_token: v.local }).eq('id', companyId)
  if (error) {
    if (error.code === '23505') return { error: 'Ten adres jest już zajęty przez inną firmę. Wybierz inny.', status: 409 }
    return { error: 'Nie udało się zapisać adresu.', status: 500 }
  }
  return { address: inboxAddress(v.local) }
}

export async function recentInboxLog(companyId: string, limit = 5): Promise<InboxLogRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select('id, created_at, from_email, subject, attachments, saved, status, replied_at, handled_at, handled_action, opened_at')
    .eq('company_id', companyId)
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
          const settled = r.status === 'saved' ? await emailDocumentsSettled(companyId, r) : await sameEmailSettled(companyId, r)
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
async function emailDocumentsSettled(companyId: string, msg: { created_at: string; from_email: string | null; subject: string | null }): Promise<boolean> {
  const docs = await emailDocuments(companyId, msg)
  if (!docs.length) return false
  const { data, error } = await createServiceRoleClient()
    .from('documents')
    .select('id, status, ksef_invoice_id, duplicate_of, ksef_invoice:ksef_imported_invoices!ksef_invoice_id(review_status, photo_review_status)')
    .in(
      'id',
      docs.map(d => d.id),
    )
  if (error || !data || data.length !== docs.length) return false
  return (data as unknown as { status: string | null; ksef_invoice_id: string | null; duplicate_of: string | null; ksef_invoice: { review_status: string | null; photo_review_status: string | null } | null }[]).every(d => {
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
    ? await supabase.from('email_inbound_blocked').upsert({ company_id: companyId, sender: v.sender, created_by: by }, { onConflict: 'company_id,sender' })
    : await supabase.from('email_inbound_blocked').delete().eq('company_id', companyId).eq('sender', v.sender)
  if (error) return { error: 'Nie udało się zapisać listy zablokowanych.', status: 500 }
  return { sender: v.sender }
}

async function resendGet<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.resend.com${path}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } })
  if (!res.ok) throw new Error(`Resend ${res.status}`)
  return (await res.json()) as T
}

/** Osoba, w imieniu której zapisujemy dokument: członek firmy z adresem nadawcy, a gdy go nie ma – właściciel. */
async function uploaderFor(companyId: string, fromEmail: string) {
  const supabase = createServiceRoleClient()
  const { data: members } = await supabase.from('company_users').select('user_id, role, permissions').eq('company_id', companyId)
  const ids = [...new Set((members ?? []).map(m => String(m.user_id)))]
  if (!ids.length) return null
  const { data: users } = await supabase.from('users').select('id, name, email').in('id', ids)
  const byEmail = (users ?? []).find(u => String(u.email ?? '').toLowerCase() === fromEmail)
  if (byEmail) {
    // Nadawca to członek firmy: polisę z maila dopisujemy do „Moje polisy”, jeśli ma dostęp do polis, pojazdów i leasingów
    const own = (members ?? []).filter(m => String(m.user_id) === String(byEmail.id))
    const fleet = own.some(m => effectivePermissions(String(m.role), (m.permissions as string[] | null) ?? null).includes('fleet'))
    return { id: String(byEmail.id), name: String(byEmail.name ?? ''), email: String(byEmail.email ?? ''), fleet }
  }
  const top = strongestMembership((members ?? []).map(m => ({ role: String(m.role), user_id: String(m.user_id) })))
  const u = (users ?? []).find(x => String(x.id) === top?.user_id)
  return u ? { id: String(u.id), name: String(u.name ?? ''), email: String(u.email ?? ''), fleet: false } : null
}

/** Obsługa zdarzenia „email.received”. Zwraca krótkie podsumowanie (do logów). */
export async function handleReceivedEmail(event: ReceivedEmailEvent): Promise<Record<string, unknown>> {
  const d = event.data ?? {}
  const emailId = String(d.email_id ?? '')
  if (event.type !== 'email.received' || !emailId) return { skipped: 'not email.received' }
  const tokens = tokensFromRecipients([...(d.to ?? []), ...(d.cc ?? []), ...(d.received_for ?? [])])
  if (!tokens.length) return { skipped: 'no company address' }
  const supabase = createServiceRoleClient()
  const fromEmail = bareEmail(String(d.from ?? ''))
  const subject = String(d.subject ?? '').slice(0, 300)
  const out: Record<string, unknown> = {}
  // Treść maila i pełna lista załączników do podglądu („Podgląd” przy mailu); webhook ma tylko metadane
  const full = await fetchEmailContent(emailId)

  for (const token of tokens) {
    const { data: company } = await supabase
      .from('companies')
      .select('id, name, nip, regon, krs')
      .eq('invoice_inbox_token', token)
      .is('deleted_at', null)
      .maybeSingle()
    if (!company) {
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
    const wanted = pickAttachments(d.attachments ?? [])
    // Za duże załączniki nie trafiają do zapisu – ale użytkownik musi o nich wiedzieć (notatka przy mailu)
    const tooBig = (d.attachments ?? [])
      .filter(a => (a.size ?? 0) > MAX_ATTACHMENT_BYTES)
      .map(a => `❌ ${a.filename ?? 'файл'}: завеликий (ліміт ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} МБ) – додайте його в «Мої документи» → «Додати документ» (до 50 МБ)`)
    // Ten sam mail drugi raz (Resend ponawia webhook) – unikalny provider_id
    const { data: log, error: logErr } = await supabase
      .from('email_inbound_log')
      .insert({
        provider_id: `${emailId}:${companyId}`,
        company_id: companyId,
        from_email: fromEmail.slice(0, 300),
        message_id: d.message_id ? String(d.message_id).slice(0, 500) : null,
        subject,
        attachments: wanted.length,
        saved: 0,
        status: wanted.length ? 'processing' : 'no_attachments',
        ...(full ? { body_text: full.body, attachment_list: full.attachments } : {}),
      })
      .select('id')
      .single()
    if (logErr || !log) {
      out[token] = logErr?.code === '23505' ? 'duplicate' : `log error: ${logErr?.message}`
      continue
    }
    // Mail z systemu rezerwacji (np. Booksy): wizyta trafia sama do Kalendarza Google osób, które to włączyły
    const booking = await handleBookingEmail({ companyId, logId: String(log.id), fromEmail, subject, body: full?.body ?? null }).catch(e => {
      console.error('[email/inbound] kalendarz', (e as Error).message)
      return null
    })
    if (booking?.notes.length) await supabase.from('email_inbound_log').update({ note: booking.notes.join('\n').slice(0, 4000) }).eq('id', log.id)
    if (booking?.handled && !wanted.length) {
      await markEmailHandled(companyId, String(log.id), 'auto', booking.userIds[0])
      out[token] = 'booking → calendar'
      continue
    }
    if (!wanted.length) {
      if (tooBig.length) await supabase.from('email_inbound_log').update({ status: 'error', note: tooBig.join('\n') }).eq('id', log.id)
      await notifyNewEmail({ companyId, logId: String(log.id), fromEmail, subject, saved: 0, of: 0 })
      out[token] = 'no attachments'
      continue
    }

    const saved = await processAttachments({ logId: String(log.id), emailId, company, fromEmail, subject, wanted, skipped: tooBig })
    await notifyNewEmail({ companyId, logId: String(log.id), fromEmail, subject, saved, of: wanted.length })
    out[token] = { saved, of: wanted.length }
  }
  return out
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
  const user = await uploaderFor(companyId, fromEmail)
  if (!user) {
    await supabase.from('email_inbound_log').update({ status: 'error', note: 'Firma nie ma użytkowników' }).eq('id', o.logId)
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
  }

  let saved = 0
  let locked = 0
  const notes: string[] = [...(o.skipped ?? [])]
  // PDF z hasłem: najpierw hasło od użytkownika, potem typowe hasła z danych firmy (np. ostatnie 4 cyfry NIP)
  const passwords = [...(o.password ? [o.password] : []), ...pdfPasswordCandidates(company)]
  try {
    const list = await resendGet<{ data: (InboundAttachment & { download_url?: string })[] }>(`/emails/receiving/${emailId}/attachments`)
    const byId = new Map((list.data ?? []).map(a => [a.id, a]))
    for (let i = 0; i < wanted.length; i++) {
      const a = byId.get(wanted[i].id)
      if (!a?.download_url) {
        notes.push(`❌ ${wanted[i].filename ?? 'файл'}: не вдалося завантажити вкладення з пошти – натисніть «Спробувати ще раз» біля листа`)
        continue
      }
      try {
        const res = await fetch(a.download_url)
        if (!res.ok) throw new Error(`pobieranie ${res.status}`)
        let bytes: Uint8Array = new Uint8Array(await res.arrayBuffer())
        if (bytes.length > MAX_ATTACHMENT_BYTES) {
          notes.push(`❌ ${a.filename ?? 'файл'}: завеликий (ліміт ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} МБ) – додайте його в «Мої документи» → «Додати документ» (до 50 МБ)`)
          continue
        }
        // Excel, Word, CSV…: tylko zapis w „Moich dokumentach” (dokument „inne”), bez odczytu AI
        if (!isReadableByAi(a)) {
          const { line } = await saveOtherFile({ companyId, userId: user.id, bytes, contentType: attachmentType(a), fileName: a.filename || 'plik', note: text, source: 'email' })
          if (!line.startsWith('❌')) saved++
          notes.push(line)
          continue
        }
        if (attachmentType(a) === 'application/pdf' && isEncryptedPdf(bytes)) {
          const plain = await decryptPdf(bytes, passwords)
          if (!plain) {
            locked++
            notes.push(`🔒 ${a.filename ?? 'plik'}: PDF chroniony hasłem – wpisz hasło przy mailu`)
            continue
          }
          bytes = plain
          notes.push(`🔓 ${a.filename ?? 'plik'}: otwarto PDF z hasłem`)
        }
        const line = await saveWhatsAppDocument(
          ctx,
          { bytes, contentType: attachmentType(a), fileName: a.filename || 'faktura.pdf', storedUrl: '', originalName: a.filename ?? null },
          i,
          { source: 'email', skipProtocol: true, startedAt: Date.now() },
        )
        if (!line.startsWith('❌')) saved++
        notes.push(line)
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
async function fetchEmailContent(emailId: string): Promise<{ body: string; attachments: InboxAttachmentInfo[] } | null> {
  try {
    const e = await resendGet<{ text?: string | null; html?: string | null; attachments?: InboundAttachment[] }>(`/emails/receiving/${emailId}`)
    return {
      body: emailBodyText(e),
      attachments: (e.attachments ?? [])
        .filter(a => !(a.content_disposition === 'inline' && attachmentType(a).startsWith('image/') && (a.size ?? 0) < 30_000))
        .slice(0, 50)
        .map(a => ({ name: String(a.filename ?? 'plik').slice(0, 200), size: a.size ?? null, type: attachmentType(a) })),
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
async function notifyNewEmail(o: { companyId: string; logId: string; fromEmail: string; subject: string; saved: number; of: number }) {
  const supabase = createServiceRoleClient()
  const { data: log } = await supabase.from('email_inbound_log').select('note').eq('id', o.logId).maybeSingle()
  const found = String(log?.note ?? '')
    .split('\n')
    .filter(l => /^(✅|🧾|📝|⚠️|🔒|❌|♻️)/.test(l.trim()))
    .slice(0, 4)
    .join('\n')
  const files = o.of ? (found || `Zapisano ${o.saved} z ${o.of} w Moich dokumentach.`) : 'Bez załączników – zobacz treść maila.'
  const title = `Nowy e-mail do obróbki od ${o.fromEmail || 'nieznanego nadawcy'}`.slice(0, 200)
  const body = [o.subject ? `„${o.subject}”` : null, files, 'Otwórz i wybierz: dodaj do kosztów, odpowiedz, odrzuć albo oznacz jako załatwione.']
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
    const { data: members } = await supabase.from('company_users').select('user_id, role, permissions').eq('company_id', o.companyId)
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
    await Promise.all(ids.map(id => sendPushToUser(id, { title, body: body.split('\n')[1] ?? title, url: link, companyId: o.companyId, tag: `email-${o.logId}` }).catch(() => 0)))
  } catch (e) {
    console.error('[email-inbound] push:', (e as Error).message)
  }
}

/** Mail załatwiony: zapisuje kto i jak, a powiadomienie w dzwonku o tym mailu oznacza jako przeczytane. */
export async function markEmailHandled(companyId: string, logId: string, action: HandledAction | null, userId: string, opts: { onlyIfOpen?: boolean } = {}) {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('email_inbound_log')
    .update(action ? { handled_at: new Date().toISOString(), handled_by: userId, handled_action: action } : { handled_at: null, handled_by: null, handled_action: null })
    .eq('id', logId)
    .eq('company_id', companyId)
  if (opts.onlyIfOpen) q = q.is('handled_at', null)
  const { error } = await q
  if (error) return { error: error.message }
  if (action) {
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
  if (error) return { error: error.message }
  await supabase.from('client_notifications').delete().eq('company_id', companyId).eq('metadata->>email_log_id', logId)
  return { ok: true as const }
}

/**
 * „Dodaj do kosztów” przy dokumencie z maila (np. nota odsetkowa, faktura, paragon): dokument staje się dokumentem zakupu,
 * AI czyta pozycje i dodaje go do Faktury → Zakupy z oznaczeniem „z maila – do obróbki” (do opisu przez fakturzystkę).
 */
export async function emailDocumentToCost(companyId: string, logId: string, documentId: string, userId: string): Promise<{ invoiceId: string } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: d } = await supabase
    .from('documents')
    .select('id, document_type, source, ksef_invoice_id, duplicate_of, mime_type')
    .eq('id', documentId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!d || d.source !== 'email') return { error: 'Nie znaleziono dokumentu.', status: 404 }
  if (d.ksef_invoice_id) {
    await markEmailHandled(companyId, logId, 'cost', userId)
    return { invoiceId: String(d.ksef_invoice_id) }
  }
  if (d.duplicate_of) return { error: 'Ten dokument jest już w aplikacji (dubel).', status: 409 }
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(String(d.mime_type))) {
    return { error: 'Do kosztów można dodać PDF albo zdjęcie dokumentu.', status: 400 }
  }
  if (d.document_type === 'sales_invoice') return { error: 'To faktura sprzedaży – otwórz ją w Faktury → Sprzedaż.', status: 400 }
  if (d.document_type !== 'cost_invoice' && d.document_type !== 'receipt') {
    await supabase.from('documents').update({ document_type: 'cost_invoice' }).eq('id', documentId)
  }
  const { promotePhotoPurchase } = await import('@/lib/documents/photo-purchase')
  const r = await promotePhotoPurchase(documentId, { force: true })
  let invoiceId: string | null = r.ok ? r.invoiceId : null
  if (!invoiceId) {
    const { data: again } = await supabase.from('documents').select('ksef_invoice_id').eq('id', documentId).maybeSingle()
    invoiceId = (again?.ksef_invoice_id as string | null) ?? null
  }
  if (!invoiceId) return { error: r.ok ? 'Nie udało się dodać do kosztów.' : r.error, status: 422 }
  await markEmailHandled(companyId, logId, 'cost', userId)
  return { invoiceId }
}

/** „Podgląd” maila: treść, załączniki i co z nimi zrobiliśmy. Starsze maile bez zapisanej treści pobiera z Resend. */
export async function inboundMessage(companyId: string, logId: string): Promise<InboxMessage | null> {
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('email_inbound_log')
    .select('id, created_at, from_email, subject, attachments, saved, status, replied_at, handled_at, handled_action, note, reply_text, body_text, attachment_list, provider_id')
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
      await supabase.from('email_inbound_log').update({ body_text: full.body, attachment_list: full.attachments }).eq('id', logId)
    }
  }
  msg.documents = await emailDocuments(companyId, msg)
  // Pierwsze otwarcie „Podglądu”: na liście „Ostatnie maile” mail przestaje być pogrubiony (dla całej firmy).
  await supabase.from('email_inbound_log').update({ opened_at: new Date().toISOString() }).eq('id', logId).is('opened_at', null)
  return msg
}

/** Pliki zapisane z tego maila: źródło „email”, opis „Z maila od …”, dodane po odebraniu maila. */
async function emailDocuments(companyId: string, msg: { created_at: string; from_email: string | null; subject: string | null }): Promise<InboxSavedDocument[]> {
  const desc = emailDocDescription(String(msg.from_email ?? ''), String(msg.subject ?? ''))
  const { data } = await createServiceRoleClient()
    .from('documents')
    .select('id, file_name, original_file_name, file_url, mime_type, document_type, description, amount, currency, counterparty, ksef_invoice_id, duplicate_of')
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
export async function summarizeEmailDocument(companyId: string, documentId: string): Promise<{ summary: string } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  const { data: d } = await supabase
    .from('documents')
    .select('id, file_path, file_name, mime_type, description, source')
    .eq('id', documentId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!d || d.source !== 'email') return { error: 'Nie znaleziono dokumentu.', status: 404 }
  if (!SPREADSHEET_MIME.includes(String(d.mime_type))) return { error: 'AI czyta tu tylko arkusze Excel (.xlsx) i CSV.', status: 400 }
  const file = await getBlob(String(d.file_path), { access: 'private' }).catch(() => null)
  if (!file || file.statusCode !== 200 || !file.stream) return { error: 'Nie udało się otworzyć pliku.', status: 500 }
  const bytes = new Uint8Array(await new Response(file.stream).arrayBuffer())
  const summary = await summarizeSpreadsheet({ bytes, mime: String(d.mime_type), fileName: String(d.file_name ?? 'arkusz'), companyId })
  if (!summary) return { error: 'AI nie odczytało tego arkusza.', status: 422 }
  const base = String(d.description ?? '').split(AI_SUMMARY_PREFIX)[0]
  await supabase.from('documents').update({ description: (base + AI_SUMMARY_PREFIX + summary).slice(0, 5000) }).eq('id', documentId)
  return { summary }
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
    .select('id, company_id, provider_id, from_email, subject, status')
    .eq('id', logId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!row) return { error: 'Nie znaleziono maila.', status: 404 }
  if (row.status !== 'error' && row.status !== 'locked' && row.status !== 'no_attachments') return { error: 'Ten mail nie wymaga ponownego odczytu.', status: 400 }
  const emailId = String(row.provider_id ?? '').split(':')[0]
  const { data: company } = await supabase.from('companies').select('id, name, nip, regon, krs').eq('id', companyId).maybeSingle()
  if (!emailId || !company) return { error: 'Brak danych maila.', status: 400 }
  let wanted: InboundAttachment[]
  try {
    const list = await resendGet<{ data: InboundAttachment[] }>(`/emails/receiving/${emailId}/attachments`)
    wanted = pickAttachments(list.data ?? [])
  } catch (e) {
    return { error: `Nie udało się pobrać maila z Resend (${(e as Error).message}).`, status: 502 }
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
  if (text.length < 2) return { error: 'Wpisz treść odpowiedzi.', status: 400 }
  if (text.length > 5000) return { error: 'Odpowiedź może mieć najwyżej 5000 znaków.', status: 400 }
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('email_inbound_log')
    .select('id, company_id, from_email, subject, message_id, body_text, created_at')
    .eq('id', o.logId)
    .eq('company_id', o.companyId)
    .maybeSingle()
  const to = String(row?.from_email ?? '')
  if (!row || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) return { error: 'Nie znaleziono maila albo nadawca nie ma poprawnego adresu.', status: 404 }
  const address = await companyInboxAddress(o.companyId)
  if (!address) return { error: 'Firma nie ma adresu do faktur.', status: 400 }
  const { data: company } = await supabase.from('companies').select('name').eq('id', o.companyId).maybeSingle()
  const companyName = String(company?.name ?? '')
  // Stopka osoby z Ustawień („Stopki maili pracowników”), a bez niej prosta stopka „imię, firma”
  const custom = o.signatureUserId === 'none' ? null : await loadEmailSignature(o.companyId, o.signatureUserId || o.user.id)
  // Kolejność jak w Gmailu/Outlooku: treść → stopka → cytowany oryginał (data, nadawca, treść)
  const q = quoteOriginal({ from: to, subject: row.subject as string | null, body: row.body_text as string | null, at: row.created_at as string | null })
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

const escHtml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Cytat odebranego maila pod odpowiedzią: „W dniu … <nadawca> napisał(a):” i treść (jak „Odpowiedz” w Gmailu). */
export function quoteOriginal(o: { from: string; subject: string | null; body: string | null; at: string | null }): { text: string; html: string } {
  const when = o.at
    ? new Date(o.at).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : ''
  const head = `${when ? `W dniu ${when} ` : ''}${o.from} napisał(a):`
  let body = (o.body ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (body.length > 4000) body = body.slice(0, 4000).trimEnd() + ' …'
  if (!body) body = o.subject ? `Temat: ${o.subject}` : ''
  const text = `\n\n${head}\n${body.split('\n').map(l => `> ${l}`).join('\n')}`
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#555;margin-top:22px;max-width:600px">` +
    `<div style="margin-bottom:6px">${escHtml(head)}</div>` +
    `<blockquote style="margin:0 0 0 4px;padding:0 0 0 12px;border-left:2px solid #ccc;color:#555">${escHtml(body).replace(/\n/g, '<br>')}</blockquote></div>`
  return { text, html }
}
