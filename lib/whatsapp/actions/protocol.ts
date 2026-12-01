import { createServiceRoleClient } from '@/lib/supabase/server'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { attachProtocolToInvoice, createProtocolDraft, deleteProtocolDraft, invoiceNumberFromText, draftSummary, issueProtocolInvoice, setDraftProject, updateProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { formatDraftForWhatsApp, parseProtocolReply } from '@/lib/invoicing/protocol-core'
import type { WaContext, WaMedia, WhatsAppAction } from '../router'

/**
 * Faktura sprzedaży z protokołu odbioru przez WhatsApp:
 * 1. zdjęcie / PDF protokołu (z dopiskiem „protokół”, „wystaw fakturę”… albo rozpoznany przez AI w akcji dokumentów)
 *    → AI czyta protokół → szkic faktury → podsumowanie z prośbą o potwierdzenie,
 * 2. odpowiedź „TAK” wystawia fakturę (i wysyła do KSeF), „TAK BEZ KSEF” tylko wystawia, „NIE” usuwa szkic,
 *    „VAT 8” / „TERMIN 30” poprawia szkic i odsyła nowe podsumowanie.
 * Bez potwierdzenia faktura nie jest wystawiana.
 */

const PENDING_DAYS = 7

/** Dopisek przy pliku, który oznacza „zrób z tego fakturę”. */
export function looksLikeProtocolHint(normalized: string): boolean {
  return /\bprotok|\bodbior|wystaw\w* faktur|faktur\w* sprzedaz|zrob\w* faktur|faktur\w* (z|na podstawie) (tego|protok)|\bdo faktury \S*\d/.test(normalized)
}

const canInvoice = (ctx: WaContext, companyId: string) =>
  ctx.company?.id === companyId ? ctx.permissions.includes('invoices') : !!ctx.companies.find(c => c.id === companyId)?.permissions?.includes('invoices')

/** Czyta protokół i zapisuje szkic + oczekujące potwierdzenie. Zwraca tekst odpowiedzi albo null (to nie protokół). */
export async function draftFromProtocolFile(ctx: WaContext, m: WaMedia, opts: { force: boolean }): Promise<string | null> {
  const company = ctx.company!
  const reading = await readProtocol({ file: { bytes: m.bytes!, mime: m.contentType }, company, companyId: company.id })
  // To gotowa faktura (z numerem), nie protokół: obsłuży ją ścieżka faktur ze zdjęć (oryginalny numer, pytanie o KSeF)
  if (!('error' in reading) && reading.is_invoice) return NOT_PROTOCOL_INVOICE
  if ('error' in reading) return opts.force ? `❌ ${reading.error}. Możesz dodać fakturę z protokołu w aplikacji: Faktury → Nowa → „Z protokołu”.` : null
  if (!reading.items.length || (!reading.is_protocol && !opts.force)) {
    return opts.force ? '❓ Nie znalazłem w tym pliku prac ani kwot do zafakturowania. Sprawdź, czy to protokół odbioru, albo wystaw fakturę w aplikacji.' : null
  }
  const draft = await createProtocolDraft({
    companyId: company.id,
    userId: ctx.user!.id,
    via: 'whatsapp',
    reading,
    file: { bytes: m.bytes!, mime: m.contentType, name: `protokol-whatsapp-${new Date().toISOString().slice(0, 10)}.${m.contentType === 'application/pdf' ? 'pdf' : 'jpg'}` },
  })
  if ('error' in draft) return `❌ Nie udało się przygotować faktury: ${draft.error}`

  const supabase = createServiceRoleClient()
  // Starsze, niepotwierdzone szkice tej osoby zostają w aplikacji, ale „TAK” dotyczy już tylko najnowszego
  await supabase.from('whatsapp_pending_invoices').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('user_id', ctx.user!.id).eq('status', 'pending')
  const { error } = await supabase.from('whatsapp_pending_invoices').insert({
    company_id: company.id,
    invoice_id: draft.invoiceId,
    user_id: ctx.user!.id,
    phone: ctx.phone,
  })
  if (error) {
    console.error('[whatsapp/protocol] zapis potwierdzenia:', error.message)
    return `${formatDraftForWhatsApp(draft.summary).split('\nOdpisz:')[0]}\n\nSzkic jest w aplikacji – wystaw go tam:\n${draft.summary.link}`
  }
  if (ctx.messageId) {
    await supabase.from('whatsapp_messages').update({ processed: true, processed_at: new Date().toISOString(), document_type: 'sales_invoice' }).eq('id', ctx.messageId)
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
      return { intent: 'protocol', reply: `Nie masz uprawnień do wystawiania faktur w firmie ${ctx.company.name}. Poproś właściciela o dostęp.` }
    }
    const file = ctx.media.find(m => m.bytes && PROTOCOL_FILE_TYPES.includes(m.contentType))
    if (!file) return { intent: 'protocol', reply: 'Protokół wyślij jako PDF albo zdjęcie (JPG, PNG).' }
    // „protokół do faktury FMPP/95/10/2026” – dołączenie do wystawionej już faktury, bez nowego szkicu
    const number = invoiceNumberFromText(ctx.text)
    if (number) {
      const ext = file.contentType === 'application/pdf' ? 'pdf' : 'jpg'
      const r = await attachProtocolToInvoice({
        companyId: ctx.company.id,
        userId: ctx.user.id,
        number,
        file: { bytes: file.bytes!, mime: file.contentType, name: `protokol-${number.replace(/[^\w-]+/g, '_')}.${ext}` },
      })
      return {
        intent: 'protocol_attach',
        reply: 'error' in r ? `❓ ${r.error} Sprawdź numer albo dołącz protokół w aplikacji (faktura → Załączniki).` : `📎 Dołączyłem protokół do faktury ${r.label}.`,
      }
    }
    return {
      intent: 'protocol',
      reply: `📄 Mam protokół dla firmy ${ctx.company.name}. Odczytuję go i za chwilę wyślę szkic faktury do zatwierdzenia.`,
      background: async () => {
        try {
          const reply = await draftFromProtocolFile(ctx, file, { force: true })
          if (reply === NOT_PROTOCOL_INVOICE) return await keepAsDocument(ctx, file, null)
          if (reply && !/^[❓❌]/u.test(reply)) return reply
          // Nie wyszła faktura: plik i tak trafia do Dokumentów, żeby nie został tylko w historii WhatsApp
          return await keepAsDocument(ctx, file, reply)
        } catch (e) {
          console.error('[whatsapp/protocol]', (e as Error).message)
          return '❌ Nie udało się odczytać protokołu. Spróbuj ponownie albo dodaj fakturę w aplikacji.'
        }
      },
    }
  },
}

export const protocolReplyAction: WhatsAppAction = {
  key: 'protocol_reply',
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
    if (!canInvoice(ctx, pending.company_id)) {
      return { intent: 'protocol_reply', reply: 'Nie masz już uprawnień do wystawiania faktur w tej firmie.' }
    }
    // Faktury sprzedaży ze zdjęć: jedna odpowiedź dla całej paczki zdjęć
    if (pending.kind === 'photo') return photoBatchReply(ctx, pending, reply)

    const close = (status: 'issued' | 'cancelled', result: string) =>
      supabase.from('whatsapp_pending_invoices').update({ status, result: result.slice(0, 1000), decided_at: new Date().toISOString() }).eq('id', pending.id).eq('status', 'pending')

    if (reply.kind === 'cancel') {
      const ok = await deleteProtocolDraft(pending.invoice_id)
      await close('cancelled', ok ? 'usunięto szkic' : 'szkic nie istniał')
      return { intent: 'protocol_cancel', reply: ok ? '🗑️ Usunąłem szkic faktury. Nic nie zostało wystawione.' : 'Szkic był już usunięty albo wystawiony w aplikacji.' }
    }

    if (reply.kind === 'project') {
      // Nazwę nowego projektu bierzemy z oryginalnego tekstu (wielkie litery, polskie znaki)
      const original = reply.create ? ctx.text.match(/^\s*projekt\s*:?\s*(?:nowy|dodaj|utw[oó]rz|za[lł][oó][zż])\s*:?\s*(.+)$/i)?.[1]?.trim() : null
      const r = await setDraftProject(pending.invoice_id, reply.create ? original || reply.name : reply.name, reply.create)
      if ('error' in r) return { intent: 'protocol_edit', reply: `❓ ${r.error}` }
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
    if (!claimed?.length) return { intent: 'protocol_issue', reply: 'Ta faktura jest już wystawiana.' }
    return {
      intent: 'protocol_issue',
      reply: reply.ksef ? '⏳ Wystawiam fakturę i wysyłam do KSeF…' : '⏳ Wystawiam fakturę…',
      background: async () => {
        const r = await issueProtocolInvoice(pending.invoice_id, { ksef: reply.ksef, userId: ctx.user?.id ?? null })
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
async function photoBatchReply(ctx: WaContext, last: Pending, reply: NonNullable<ReturnType<typeof parseProtocolReply>>) {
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
  if (!batch.length) return { intent: 'photo_reply', reply: 'Nie masz już uprawnień do wystawiania faktur w tej firmie.' }
  if (reply.kind !== 'issue' && reply.kind !== 'cancel') {
    return { intent: 'photo_reply', reply: 'Szkice faktur ze zdjęć poprawisz w aplikacji: Faktury → Sprzedaż → „Ze zdjęć”. Tu odpisz *TAK*, *TAK BEZ KSEF* albo *NIE*.' }
  }
  const ids = batch.map(p => p.id)
  if (reply.kind === 'cancel') {
    let removed = 0
    for (const p of batch) if (await deleteProtocolDraft(p.invoice_id)) removed++
    await supabase.from('whatsapp_pending_invoices').update({ status: 'cancelled', decided_at: new Date().toISOString(), result: 'usunięto szkic' }).in('id', ids).eq('status', 'pending')
    return { intent: 'photo_cancel', reply: `🗑️ Usunęłam ${removed === 1 ? 'szkic faktury' : `szkice faktur (${removed})`}. Zdjęcia zostały w „Moje dokumenty”.` }
  }
  // Zajmujemy potwierdzenia od razu – podwójne „TAK” nie zapisze faktur dwa razy
  const { data: claimed } = await supabase
    .from('whatsapp_pending_invoices')
    .update({ status: 'issued', decided_at: new Date().toISOString() })
    .in('id', ids)
    .eq('status', 'pending')
    .select('id, invoice_id')
  if (!claimed?.length) return { intent: 'photo_issue', reply: 'Te faktury są już zapisywane.' }
  return {
    intent: 'photo_issue',
    reply: reply.ksef ? `⏳ Zapisuję ${claimed.length === 1 ? 'fakturę' : `faktury (${claimed.length})`} i wysyłam do KSeF…` : `⏳ Zapisuję ${claimed.length === 1 ? 'fakturę' : `faktury (${claimed.length})`} bez wysyłania do KSeF…`,
    background: async () => {
      const lines: string[] = []
      for (const c of claimed) {
        const r = await issueProtocolInvoice(c.invoice_id, { ksef: reply.ksef, userId: ctx.user?.id ?? null })
        await supabase.from('whatsapp_pending_invoices').update({ status: r.ok ? 'issued' : 'pending', result: r.message.slice(0, 1000) }).eq('id', c.id)
        lines.push(r.message.replace('Nie wysłałem jej do KSeF – zrobisz to w aplikacji.', 'Bez KSeF – wyślesz ją w aplikacji, gdy zechcesz.'))
      }
      return `${lines.join('\n\n')}\n\nFaktury są w Faktury → Sprzedaż (wystawione).`
    },
  }
}
