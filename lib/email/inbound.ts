import { createServiceRoleClient } from '@/lib/supabase/server'
import { isDemoCompany } from '@/lib/demo/guard'
import { saveWhatsAppDocument } from '@/lib/whatsapp/actions/document'
import { normalizeText, type WaContext } from '@/lib/whatsapp/router'
import { strongestMembership } from '@/lib/auth/company-access'
import {
  attachmentType,
  bareEmail,
  inboxAddress,
  MAX_ATTACHMENT_BYTES,
  newInboxToken,
  pickAttachments,
  tokensFromRecipients,
  type InboundAttachment,
} from './inbound-core'

/**
 * Faktury z maila: mail przekazany na adres firmy (<token>@faktury.mojasuperksiegowa.pl) przychodzi z Resend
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
    attachments?: InboundAttachment[]
  }
}

export interface InboxLogRow {
  created_at: string
  from_email: string | null
  subject: string | null
  attachments: number
  saved: number
  status: string
}

/** Adres firmy do przekazywania faktur (tworzy go przy pierwszym otwarciu albo na życzenie od nowa). */
export async function companyInboxAddress(companyId: string, opts: { regenerate?: boolean } = {}): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('companies').select('invoice_inbox_token').eq('id', companyId).maybeSingle()
  if (error) {
    // Baza bez migracji 105
    console.error('[email-inbox]', error.message)
    return null
  }
  let token = (data as { invoice_inbox_token?: string | null } | null)?.invoice_inbox_token ?? null
  if (!token || opts.regenerate) {
    for (let i = 0; i < 5; i++) {
      const next = newInboxToken()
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

export async function recentInboxLog(companyId: string): Promise<InboxLogRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select('created_at, from_email, subject, attachments, saved, status')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(5)
  if (error) return []
  return (data ?? []) as InboxLogRow[]
}

async function resendGet<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.resend.com${path}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } })
  if (!res.ok) throw new Error(`Resend ${res.status}`)
  return (await res.json()) as T
}

/** Osoba, w imieniu której zapisujemy dokument: członek firmy z adresem nadawcy, a gdy go nie ma – właściciel. */
async function uploaderFor(companyId: string, fromEmail: string) {
  const supabase = createServiceRoleClient()
  const { data: members } = await supabase.from('company_users').select('user_id, role').eq('company_id', companyId)
  const ids = [...new Set((members ?? []).map(m => String(m.user_id)))]
  if (!ids.length) return null
  const { data: users } = await supabase.from('users').select('id, name, email').in('id', ids)
  const byEmail = (users ?? []).find(u => String(u.email ?? '').toLowerCase() === fromEmail)
  if (byEmail) return { id: String(byEmail.id), name: String(byEmail.name ?? ''), email: String(byEmail.email ?? '') }
  const top = strongestMembership((members ?? []).map(m => ({ role: String(m.role), user_id: String(m.user_id) })))
  const u = (users ?? []).find(x => String(x.id) === top?.user_id)
  return u ? { id: String(u.id), name: String(u.name ?? ''), email: String(u.email ?? '') } : null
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

  for (const token of tokens) {
    const { data: company } = await supabase
      .from('companies')
      .select('id, name, nip')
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
    const wanted = pickAttachments(d.attachments ?? [])
    // Ten sam mail drugi raz (Resend ponawia webhook) – unikalny provider_id
    const { data: log, error: logErr } = await supabase
      .from('email_inbound_log')
      .insert({
        provider_id: `${emailId}:${companyId}`,
        company_id: companyId,
        from_email: fromEmail.slice(0, 300),
        subject,
        attachments: wanted.length,
        saved: 0,
        status: wanted.length ? 'processing' : 'no_attachments',
      })
      .select('id')
      .single()
    if (logErr || !log) {
      out[token] = logErr?.code === '23505' ? 'duplicate' : `log error: ${logErr?.message}`
      continue
    }
    if (!wanted.length) {
      out[token] = 'no attachments'
      continue
    }

    const user = await uploaderFor(companyId, fromEmail)
    if (!user) {
      await supabase.from('email_inbound_log').update({ status: 'error', note: 'Firma nie ma użytkowników' }).eq('id', log.id)
      continue
    }
    const text = `Z maila od ${fromEmail || 'nieznanego nadawcy'}${subject ? `: ${subject}` : ''}`
    const ctx: WaContext = {
      text,
      normalized: normalizeText(text),
      media: [],
      phone: '',
      messageId: null,
      user,
      company: { id: companyId, name: String(company.name ?? ''), nip: (company.nip as string | null) ?? null },
      role: null,
      // Tylko zapis dokumentu i odczyt faktury; bez szkiców sprzedaży z pytaniami na WhatsAppie i bez wyciągów
      permissions: ['documents'],
      companies: [],
    }

    let saved = 0
    const notes: string[] = []
    try {
      const list = await resendGet<{ data: (InboundAttachment & { download_url?: string })[] }>(`/emails/receiving/${emailId}/attachments`)
      const byId = new Map((list.data ?? []).map(a => [a.id, a]))
      for (let i = 0; i < wanted.length; i++) {
        const a = byId.get(wanted[i].id)
        if (!a?.download_url) continue
        try {
          const res = await fetch(a.download_url)
          if (!res.ok) throw new Error(`pobieranie ${res.status}`)
          const bytes = new Uint8Array(await res.arrayBuffer())
          if (bytes.length > MAX_ATTACHMENT_BYTES) continue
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
      .update({ saved, status: saved ? 'saved' : 'error', note: notes.join('\n').slice(0, 4000) })
      .eq('id', log.id)
    out[token] = { saved, of: wanted.length }
  }
  return out
}
