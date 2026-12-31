import { personModuleBlocked } from '@/lib/auth/company-access'
import { ACCOUNTANT_HIDDEN_MESSAGE, accountantBlockedModule } from '@/lib/auth/accountant-hidden'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import {
  attachProtocolToInvoice,
  createProtocolDraft,
  deleteProtocolDraft,
  invoiceNumberFromText,
  draftSummary,
  issueProtocolInvoice,
  setDraftBuyerId,
  setDraftProject,
  updateProtocolDraft,
} from '@/lib/invoicing/protocol-draft'
import { IW_BARE_YES, IW_BARE_YES_MAX_MS, IW_REPLY, IW_T } from '@/lib/invoicing/invoice-wa-texts'
import { formatDraftForWhatsApp, parseProtocolReply } from '@/lib/invoicing/protocol-core'
import type { WaContext, WaMedia, WhatsAppAction } from '../router'
import { todayInCountry } from '@/lib/today'

/**
 * Faktura sprzedaży z protokołu odbioru przez WhatsApp:
 * 1. zdjęcie / PDF protokołu (z dopiskiem „protokół”, „wystaw fakturę”… albo rozpoznany przez AI w akcji dokumentów)
 *    → AI czyta protokół → szkic faktury → podsumowanie z prośbą o potwierdzenie,
 * 2. odpowiedź „TAK” wystawia fakturę (i wysyła do KSeF), „TAK BEZ KSEF” tylko wystawia, „NIE” usuwa szkic,
 *    „VAT 8” / „TERMIN 30” poprawia szkic i odsyła nowe podsumowanie.
 * Bez potwierdzenia faktura nie jest wystawiana.
 */

// „TAK” potwierdza tylko świeży szkic tej osoby (doba): stare „TAK” z innej rozmowy nie wystawi zapomnianej faktury (H-10)
const PENDING_DAYS = 1

/** Dopisek przy pliku, który oznacza „zrób z tego fakturę”. */
export function looksLikeProtocolHint(normalized: string): boolean {
  return /\bprotok|\bodbior|wystaw\w* faktur|faktur\w* sprzedaz|zrob\w* faktur|faktur\w* (z|na podstawie) (tego|protok)|\bdo faktury \S*\d/.test(
    normalized,
  )
}

const allowed = (ctx: WaContext, companyId: string, permission: 'invoices' | 'ksef') =>
  !ctx.writeBlocked?.companyIds.includes(companyId) &&
  (ctx.company?.id === companyId
    ? ctx.permissions.includes(permission)
    : !!ctx.companies.find(c => c.id === companyId)?.permissions?.includes(permission))
const canInvoice = (ctx: WaContext, companyId: string) => allowed(ctx, companyId, 'invoices')

/**
 * Wystawia szkic po „TAK”. Wysyłka do KSeF wymaga w firmie szkicu uprawnienia KSeF, tak jak w aplikacji (audyt SEC-25);
 * bez niego faktura jest wystawiona bez wysyłki, z wyjaśnieniem w odpowiedzi.
 */
async function issueDraft(ctx: WaContext, d: { company_id: string; invoice_id: string }, ksef: boolean, links = true) {
  const send = ksef && allowed(ctx, d.company_id, 'ksef')
  const r = await issueProtocolInvoice(d.invoice_id, { ksef: send, userId: ctx.user?.id ?? null, links })
  return ksef && !send ? { ...r, message: r.message.replace(IW_T.issuedNoKsef, IW_T.issuedNoKsefPermission) } : r
}

/** Czyta protokół i zapisuje szkic + oczekujące potwierdzenie. Zwraca tekst odpowiedzi albo null (to nie protokół). */
export async function draftFromProtocolFile(
  ctx: WaContext,
  m: WaMedia,
  opts: { force: boolean },
): Promise<string | null> {
  const company = ctx.company!
  const reading = await readProtocol({
    file: { bytes: m.bytes!, mime: m.contentType },
    company,
    companyId: company.id,
    userId: ctx.user?.id,
  })
  // To gotowa faktura (z numerem), nie protokół: obsłuży ją ścieżka faktur ze zdjęć (oryginalny numer, pytanie o KSeF)
  if (!('error' in reading) && reading.is_invoice) return NOT_PROTOCOL_INVOICE
  if ('error' in reading) return opts.force ? IW_T.protocolAiError(reading.error) : null
  if (!reading.items.length || (!reading.is_protocol && !opts.force)) {
    return opts.force ? IW_T.protocolNoItems : null
  }
  const draft = await createProtocolDraft({
    companyId: company.id,
    userId: ctx.user!.id,
    via: 'whatsapp',
    reading,
    file: {
      bytes: m.bytes!,
      mime: m.contentType,
      name: `protokol-whatsapp-${todayInCountry()}.${m.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`,
    },
  })
  if ('error' in draft) return IW_T.draftFailed(draft.error)

  const supabase = createServiceRoleClient()
  // Starsze, niepotwierdzone szkice tej osoby zostają w aplikacji, ale „TAK” dotyczy już tylko najnowszego
  await supabase
    .from('whatsapp_pending_invoices')
    .update({ status: 'expired', decided_at: new Date().toISOString() })
    .eq('user_id', ctx.user!.id)
    .eq('status', 'pending')
  const { error } = await supabase.from('whatsapp_pending_invoices').insert({
    company_id: company.id,
    invoice_id: draft.invoiceId,
    user_id: ctx.user!.id,
    phone: ctx.phone,
  })
  if (error) {
    console.error('[whatsapp/protocol] zapis potwierdzenia:', error.message)
    return `${formatDraftForWhatsApp(draft.summary).split(`\n${IW_T.replyHeader}`)[0]}\n\n${IW_T.draftInApp(draft.summary.link)}`
  }
  if (ctx.messageId) {
    await supabase
      .from('whatsapp_messages')
      .update({ processed: true, processed_at: new Date().toISOString(), document_type: 'sales_invoice' })
      .eq('id', ctx.messageId)
  }
  return formatDraftForWhatsApp(draft.summary)
}

export const protocolAction: WhatsAppAction = {
  key: 'protocol',
  // Przed tankowaniem (30) i dokumentami (10): dopisek „faktura / protokół” przesądza sprawę
  priority: 40,
  match: ctx => !!ctx.user && !!ctx.company && ctx.media.length > 0 && looksLikeProtocolHint(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (!ctx.permissions.includes('invoices')) {
      return { intent: 'protocol', reply: IW_T.noPermission(ctx.company.name) }
    }
    // Moduł Protokoły odbioru: poziom osoby i blokada dla roli księgowej (przegląd 15.12, F-16)
    const blocked =
      (accountantBlockedModule(ctx.role, 'site_protocols') ? ACCOUNTANT_HIDDEN_MESSAGE : null) ??
      (await personModuleBlocked(ctx.company.id, ctx.user.id, 'site_protocols'))
    if (blocked) return { intent: 'protocol', reply: blocked }
    const file = ctx.media.find(m => m.bytes && PROTOCOL_FILE_TYPES.includes(m.contentType))
    if (!file) return { intent: 'protocol', reply: IW_T.protocolFileType }
    // „protokół do faktury FMPP/95/10/2026” – dołączenie do wystawionej już faktury, bez nowego szkicu
    const number = invoiceNumberFromText(ctx.text)
    if (number) {
      const ext = file.contentType === 'application/pdf' ? 'pdf' : 'jpg'
      const r = await attachProtocolToInvoice({
        companyId: ctx.company.id,
        userId: ctx.user.id,
        number,
        file: {
          bytes: file.bytes!,
          mime: file.contentType,
          name: `protokol-${number.replace(/[^\w-]+/g, '_')}.${ext}`,
        },
      })
      return {
        intent: 'protocol_attach',
        reply: 'error' in r ? IW_T.protocolAttachNotFound(r.error) : IW_T.protocolAttached(r.label),
      }
    }
    return {
      intent: 'protocol',
      reply: IW_T.protocolReading(ctx.company.name),
      background: async () => {
        try {
          const reply = await draftFromProtocolFile(ctx, file, { force: true })
          if (reply === NOT_PROTOCOL_INVOICE) return await keepAsDocument(ctx, file, null)
          if (reply && !/^[❓❌]/u.test(reply)) return reply
          // Nie wyszła faktura: plik i tak trafia do Dokumentów, żeby nie został tylko w historii WhatsApp
          return await keepAsDocument(ctx, file, reply)
        } catch (e) {
          console.error('[whatsapp/protocol]', (e as Error).message)
          return IW_T.protocolReadFailed
        }
      },
    }
  },
}

export const protocolReplyAction: WhatsAppAction = {
  key: 'protocol_reply',
  whenSuspended: 'self',
  priority: 90,
  match: ctx => !!ctx.user && ctx.media.length === 0 && parseProtocolReply(ctx.normalized) !== null,
  handle: async ctx => {
    const reply = parseProtocolReply(ctx.normalized)
    if (!ctx.user || !reply) return null
    const supabase = createServiceRoleClient()
    const since = new Date(Date.now() - PENDING_DAYS * 86_400_000).toISOString()
    const { data: pending } = await supabase
      .from('whatsapp_pending_invoices')
      .select('id, company_id, invoice_id, kind, created_at')
      .eq('user_id', ctx.user.id)
      .eq('status', 'pending')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    // Brak szkicu czekającego na odpowiedź: „tak” / „nie” obsłużą inne akcje
    if (!pending) return null
    // Szkic może być z innej firmy niż ta z rozmowy, dlatego zawieszenie biura sprawdzamy dla firmy szkicu
    if (ctx.writeBlocked?.companyIds.includes(pending.company_id))
      return { intent: 'protocol_reply', reply: ctx.writeBlocked.text }
    if (!canInvoice(ctx, pending.company_id)) {
      return { intent: 'protocol_reply', reply: IW_T.noPermissionNow }
    }
    // Samo „ok” / „tak” wysłane długo po pytaniu mogło dotyczyć czegoś innego – faktura (i KSeF) tylko po „WYSTAW” (K1-15)
    if (
      reply.kind === 'issue' &&
      IW_BARE_YES.test(ctx.normalized.replace(/[.!,]+$/g, '').trim()) &&
      Date.now() - new Date(pending.created_at as string).getTime() > IW_BARE_YES_MAX_MS
    )
      return { intent: 'protocol_reply', reply: IW_T.confirmStale }
    // Faktury sprzedaży ze zdjęć: jedna odpowiedź dla całej paczki zdjęć
    if (pending.kind === 'photo') return photoBatchReply(ctx, pending, reply)

    const close = (status: 'issued' | 'cancelled', result: string) =>
      supabase
        .from('whatsapp_pending_invoices')
        .update({ status, result: result.slice(0, 1000), decided_at: new Date().toISOString() })
        .eq('id', pending.id)
        .eq('status', 'pending')

    if (reply.kind === 'cancel') {
      const ok = await deleteProtocolDraft(pending.invoice_id)
      await close('cancelled', ok ? 'чернетку видалено' : 'чернетки не було')
      return { intent: 'protocol_cancel', reply: ok ? IW_T.cancelled : IW_T.cancelledGone }
    }

    if (reply.kind === 'project') {
      // Nazwę nowego projektu bierzemy z oryginalnego tekstu (wielkie litery, polskie znaki)
      const original = reply.create ? ctx.text.match(IW_REPLY.projectNewOriginal)?.[1]?.trim() : null
      const r = await setDraftProject(
        pending.invoice_id,
        reply.create ? original || reply.name : reply.name,
        reply.create,
      )
      if ('error' in r) return { intent: 'protocol_edit', reply: `❓ ${r.error}` }
      return { intent: 'protocol_edit', reply: formatDraftForWhatsApp(await draftSummary(pending.invoice_id)) }
    }

    // „NIP 1234567890”: brakujący nabywca – dane z rejestru i nowe podsumowanie
    if (reply.kind === 'buyer_id') {
      const r = await setDraftBuyerId(pending.invoice_id, reply.id)
      if ('error' in r) return { intent: 'protocol_edit', reply: r.error }
      return { intent: 'protocol_edit', reply: formatDraftForWhatsApp(await draftSummary(pending.invoice_id)) }
    }

    if (reply.kind === 'vat' || reply.kind === 'due' || reply.kind === 'date' || reply.kind === 'issue_date') {
      const r = await updateProtocolDraft(
        pending.invoice_id,
        reply.kind === 'vat'
          ? { vat_rate: reply.rate }
          : reply.kind === 'due'
            ? { due_days: reply.days }
            : reply.kind === 'date'
              ? { sale_date: reply.date }
              : { issue_date: reply.date },
      )
      if ('error' in r) return { intent: 'protocol_edit', reply: `❌ ${r.error}` }
      return { intent: 'protocol_edit', reply: formatDraftForWhatsApp(await draftSummary(pending.invoice_id)) }
    }

    // TAK: zajmujemy potwierdzenie od razu, żeby podwójne „TAK” nie wystawiło dwóch faktur
    const { data: claimed } = await supabase
      .from('whatsapp_pending_invoices')
      .update({ status: 'issued', decided_at: new Date().toISOString() })
      .eq('id', pending.id)
      .eq('status', 'pending')
      .select('id')
    if (!claimed?.length) return { intent: 'protocol_issue', reply: IW_T.issuingAlready }
    return {
      intent: 'protocol_issue',
      reply: IW_T.issuing(reply.ksef && allowed(ctx, pending.company_id, 'ksef')),
      background: async () => {
        const r = await issueDraft(ctx, pending, reply.ksef)
        await supabase
          .from('whatsapp_pending_invoices')
          .update({ status: r.ok ? 'issued' : 'pending', result: r.message.slice(0, 1000) })
          .eq('id', pending.id)
        return r.message
      },
    }
  },
}

async function keepAsDocument(ctx: WaContext, file: WaMedia, reply: string | null): Promise<string | null> {
  if (!ctx.permissions.includes('documents')) return reply
  try {
    const { saveWhatsAppDocument } = await import('./document')
    const saved = await saveWhatsAppDocument(ctx, file, 0, { skipProtocol: true })
    return reply ? `${reply}\n\n${saved}` : saved
  } catch (e) {
    console.error('[whatsapp/protocol] zapis w dokumentach:', (e as Error).message)
    return reply
  }
}

/** Dla akcji dokumentów: PDF / zdjęcie bez dopisku, które AI rozpoznało jako protokół odbioru. */
export async function protocolFromDocument(ctx: WaContext, m: WaMedia): Promise<string | null> {
  if (!ctx.user || !ctx.company || !ctx.permissions.includes('invoices') || !m.bytes) return null
  const r = await draftFromProtocolFile(ctx, m, { force: false })
  return r === NOT_PROTOCOL_INVOICE ? null : r
}

/** Znacznik: plik to wystawiona już faktura (z numerem), a nie protokół do zafakturowania. */
const NOT_PROTOCOL_INVOICE = '\u0000faktura'

type Pending = { id: string; company_id: string; invoice_id: string; kind?: string | null; created_at: string }

/** TAK / TAK BEZ KSEF / NIE dla wszystkich szkiców ze zdjęć wysłanych w jednej paczce (do godziny przed ostatnim). */
async function photoBatchReply(
  ctx: WaContext,
  last: Pending,
  reply: NonNullable<ReturnType<typeof parseProtocolReply>>,
) {
  const supabase = createServiceRoleClient()
  const from = new Date(new Date(last.created_at).getTime() - 60 * 60_000).toISOString()
  const { data } = await supabase
    .from('whatsapp_pending_invoices')
    .select('id, company_id, invoice_id')
    .eq('user_id', ctx.user!.id)
    .eq('status', 'pending')
    .eq('kind', 'photo')
    .gte('created_at', from)
    .order('created_at', { ascending: true })
  const batch = (data ?? []).filter(p => canInvoice(ctx, p.company_id))
  if (!batch.length) return { intent: 'photo_reply', reply: IW_T.noPermissionNow }
  if (reply.kind !== 'issue' && reply.kind !== 'cancel') {
    return { intent: 'photo_reply', reply: IW_T.photoFixInApp }
  }
  const ids = batch.map(p => p.id)
  if (reply.kind === 'cancel') {
    let removed = 0
    for (const p of batch) if (await deleteProtocolDraft(p.invoice_id)) removed++
    await supabase
      .from('whatsapp_pending_invoices')
      .update({ status: 'cancelled', decided_at: new Date().toISOString(), result: 'usunięto szkic' })
      .in('id', ids)
      .eq('status', 'pending')
    return { intent: 'photo_cancel', reply: IW_T.photoCancelled(removed) }
  }
  // Zajmujemy potwierdzenia od razu – podwójne „TAK” nie zapisze faktur dwa razy
  const { data: claimed } = await supabase
    .from('whatsapp_pending_invoices')
    .update({ status: 'issued', decided_at: new Date().toISOString() })
    .in('id', ids)
    .eq('status', 'pending')
    .select('id, company_id, invoice_id')
  if (!claimed?.length) return { intent: 'photo_issue', reply: IW_T.photoBusy }
  return {
    intent: 'photo_issue',
    reply: IW_T.photoSaving(claimed.length, reply.ksef && claimed.some(c => allowed(ctx, c.company_id, 'ksef'))),
    background: async () => {
      const lines: string[] = []
      for (const c of claimed) {
        const r = await issueDraft(ctx, c, reply.ksef, false)
        await supabase
          .from('whatsapp_pending_invoices')
          .update({ status: r.ok ? 'issued' : 'pending', result: r.message.slice(0, 1000) })
          .eq('id', c.id)
        lines.push(r.message.replace(IW_T.issuedNoKsef, IW_T.issuedNoKsefBatch))
      }
      return `${lines.join('\n\n')}\n\n${IW_T.photoDone}`
    },
  }
}
