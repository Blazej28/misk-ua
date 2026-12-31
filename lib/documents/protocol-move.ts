import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { contentMime } from '@/lib/files/mime'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { cleanItem, protocolNet, type SiteProtocolItem } from '@/lib/invoicing/site-protocols'
import {
  autoLinkProtocolInvoices,
  companyBasics,
  contractorByNip,
  insertSiteProtocol,
  invoiceStatusFor,
  safeFileName,
  SIGNED_BUCKET,
  writerForClient,
} from '@/lib/invoicing/site-protocols-server'
import { DP_T } from '@/lib/documents/protocol-texts'
import { projectForReading } from '@/lib/invoicing/protocol-draft'
import { todayInCountry } from '@/lib/today'

const isoDate = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null)

export type MoveResult =
  | {
      protocolId: string
      number: string
      existing?: boolean
      needsWriter?: boolean
      writerAssigned?: boolean
      invoiceNumber?: string | null
    }
  | { error: string; status: number }

/**
 * „Przenieś do Protokołów”: dokument z „Moje dokumenty” jako protokół w Faktury → Protokoły odbioru robót
 * (dane z odczytu AI, plik jako podpisany skan). Bez wybranego protokolanta trafia do protokolanta zleceniodawcy,
 * a wystawiona wcześniej faktura (ten sam NIP, ta sama kwota netto) podpina się od razu.
 */
export async function moveDocumentToProtocols(opts: {
  companyId: string
  doc: Record<string, unknown>
  userId: string | null
  writerId: string | null
  /** „Już podpisany przez obie strony”: protokół od razu zatwierdzony (bez czekania na zatwierdzenie). */
  approved?: boolean
  /** Faktura już zrobiona z tego dokumentu (sales_invoice_id) – podpinamy ją od razu. */
  invoiceId?: string | null
  /** Inne wersje tego samego protokołu (oryginał / podpisane kopie) – żeby nie zrobić drugiego. */
  familyIds?: string[]
}): Promise<MoveResult> {
  const { companyId, doc, userId } = opts
  let writerId = opts.writerId
  const id = String(doc.id)
  const supabase = createServiceRoleClient()
  // Ten plik już jest w Protokołach: nie robimy drugiego
  const { data: existing } = await supabase
    .from('site_protocols')
    .select('id, number')
    .eq('company_id', companyId)
    .in('signed_file->>document_id', [...new Set([id, ...(opts.familyIds ?? [])])])
    .limit(1)
    .maybeSingle()
  if (existing) return { protocolId: existing.id as string, number: existing.number as string, existing: true }
  if (!doc.file_path && !doc.file_url) return { error: DP_T.noFile, status: 400 }
  const file = await documentFileBytes(doc as never)
  if (!file) return { error: DP_T.downloadFailed, status: 502 }
  const mime = contentMime(
    PROTOCOL_FILE_TYPES.includes(String(doc.mime_type ?? '')) ? (doc.mime_type as string) : file.mime,
    file.bytes,
    PROTOCOL_FILE_TYPES,
  )
  if (!PROTOCOL_FILE_TYPES.includes(mime)) return { error: DP_T.badType, status: 400 }
  const name = String(doc.original_file_name || doc.file_name || 'protokol').slice(0, 200)

  const company = await companyBasics(companyId)
  const reading = await readProtocol({ file: { bytes: file.bytes, mime }, company, companyId })
  if ('error' in reading) return { error: reading.error, status: 422 }
  if (reading.is_invoice && !reading.is_protocol) return { error: DP_T.isInvoice, status: 422 }

  // Bez wybranego protokolanta: protokolant tego zleceniodawcy (po NIP-ie, a gdy go nie ma w dokumencie – po nazwie)
  const client = writerId ? null : await writerForClient(companyId, reading.buyer_nip, false, reading.buyer_name)
  if (client) writerId = client.id
  const clientNip = reading.buyer_nip || client?.nip || null

  const now = new Date().toISOString()
  const protocolDate = isoDate(reading.protocol_date) ?? isoDate(doc.doc_date as string | null) ?? todayInCountry()
  const items = reading.items.map(i => cleanItem(i)).filter((i): i is SiteProtocolItem => !!i)
  const hasWork = items.some(i => i.net > 0)
  if (!hasWork && !writerId) return { error: DP_T.noItemsMove, status: 422 }
  // Ten sam protokół wgrany drugi raz (inny plik, te same dane: zleceniodawca, data, kwota netto) – nie dublujemy
  if (hasWork && clientNip) {
    const { data: same } = await supabase
      .from('site_protocols')
      .select('id, number, client_nip')
      .eq('company_id', companyId)
      .eq('protocol_date', protocolDate)
      .eq('net_total', protocolNet(items))
      .limit(10)
    const dup = (same ?? []).find(
      x => String(x.client_nip ?? '').replace(/[^0-9A-Za-z]/g, '') === clientNip.replace(/[^0-9A-Za-z]/g, ''),
    )
    if (dup) return { protocolId: dup.id as string, number: dup.number as string, existing: true }
  }
  const path = `${companyId}/site-protocols/from-documents/${crypto.randomUUID().slice(0, 8)}/${safeFileName(name)}`
  const { error: upErr } = await supabase.storage
    .from(SIGNED_BUCKET)
    .upload(path, file.bytes, { contentType: mime, upsert: false })
  if (upErr) return { error: DP_T.uploadFailed, status: 500 }
  // Nazwa zleceniodawcy z kartoteki (ta sama co na fakturach), gdy NIP się zgadza
  const known = await contractorByNip(companyId, clientNip)
  // Projekt: z dokumentu, a gdy go nie ma – po umowie / nazwie budowy (np. „Budowa KOMPAS”) / historii nabywcy
  const projectId =
    (doc.project_id as string | null) ?? (hasWork ? await projectForReading(companyId, reading, clientNip) : null)
  const approved = hasWork && !!opts.approved
  const made = await insertSiteProtocol({
    company_id: companyId,
    writer_id: writerId,
    created_by: userId,
    project_id: projectId,
    // Bez prac do zafakturowania protokolant dostaje go „do poprawy” (uzupełni prace ze skanu);
    // podpisany przez obie strony – od razu zatwierdzony
    status: hasWork ? (approved ? 'approved' : 'submitted') : 'rejected',
    ...(approved ? { approved_at: now, approved_by: userId } : {}),
    ...(hasWork && opts.invoiceId
      ? { invoice_id: opts.invoiceId, status: 'approved', approved_at: now, approved_by: userId }
      : {}),
    reject_reason: hasWork ? null : DP_T.fillFromScan,
    submitted_at: hasWork ? now : null,
    protocol_date: protocolDate,
    site: reading.site,
    contract_number: reading.contract_number,
    period_from: isoDate(reading.period_from),
    period_to: isoDate(reading.period_to),
    client_name: known?.name ?? client?.name ?? reading.buyer_name,
    client_nip: clientNip,
    client_address: known?.address ?? reading.buyer_address,
    // Numer, przedstawiciele i uwagi dokładnie jak w dokumencie od zleceniodawcy (bez naszych notatek)
    number: reading.protocol_number ?? null,
    client_representative: reading.client_representative ?? null,
    contractor_representative: reading.contractor_representative ?? null,
    contractor_name: company.name || null,
    contractor_nip: company.nip,
    items,
    net_total: protocolNet(items),
    notes: reading.remarks ?? null,
    signed_file: { path, name, mime, size: file.bytes.length, document_id: id },
  })
  if ('error' in made) {
    await supabase.storage
      .from(SIGNED_BUCKET)
      .remove([path])
      .catch(() => undefined)
    return { error: made.error, status: 500 }
  }
  // Rodzaj „Protokół” (gdy AI wcześniej dało „Inny dokument”)
  const patch: Record<string, unknown> = { updated_at: now }
  if (!['protocol', 'sales_invoice'].includes(String(doc.document_type))) patch.document_type = 'protocol'
  await supabase.from('documents').update(patch).eq('id', id)
  // Stary protokół: faktura mogła być już wystawiona – podpinamy ją od razu (ten sam NIP i ta sama kwota netto)
  let invoiceNumber: string | null = null
  if (hasWork) {
    await autoLinkProtocolInvoices(companyId).catch(() => 0)
    const { data: after } = await supabase.from('site_protocols').select('invoice_id').eq('id', made.id).maybeSingle()
    if (after?.invoice_id)
      invoiceNumber =
        (await invoiceStatusFor([after.invoice_id as string])).get(after.invoice_id as string)?.number ?? null
  }
  return { protocolId: made.id, number: made.number, needsWriter: !hasWork, writerAssigned: !!writerId, invoiceNumber }
}

/**
 * Automatyczne przenoszenie protokołów z „Moje dokumenty” (rodzaj „Protokół”), gdy firma ma protokolantów:
 * nowe pliki i te wgrane wcześniej, jeszcze nieprzeniesione. Każdy dokument próbujemy raz (po próbie zmienia się updated_at).
 */
export async function autoMoveProtocolDocuments(companyId: string, onlyIds?: string[]): Promise<number> {
  const supabase = createServiceRoleClient()
  if (await moduleDisabledMessage(companyId, 'site_protocols')) return 0
  const { count } = await supabase
    .from('protocol_writers')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .neq('status', 'revoked')
  if (!count) return 0
  let q = supabase
    .from('documents')
    .select('*')
    .eq('company_id', companyId)
    .eq('document_type', 'protocol')
    .is('sales_invoice_id', null)
    .is('ksef_invoice_id', null)
    .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString())
    .order('created_at', { ascending: true })
    .limit(30)
  if (onlyIds?.length) q = q.in('id', onlyIds)
  const { data: docs } = await q
  let moved = 0
  for (const doc of docs ?? []) {
    // Już próbowany albo zmieniany ręcznie (updated_at później niż chwilę po dodaniu) – nie ruszamy
    const created = Date.parse(String(doc.created_at))
    const updated = Date.parse(String(doc.updated_at ?? doc.created_at))
    if (!onlyIds && updated - created > 5 * 60_000) continue
    const { data: done } = await supabase
      .from('site_protocols')
      .select('id')
      .eq('company_id', companyId)
      .eq('signed_file->>document_id', String(doc.id))
      .limit(1)
      .maybeSingle()
    if (done) continue
    // Rezerwacja dokumentu (dwie listy otwarte naraz nie mogą przenieść go dwa razy): zmiana updated_at tylko, gdy nikt go nie ruszył
    const { data: claimed } = await supabase
      .from('documents')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', String(doc.id))
      .match(doc.updated_at ? { updated_at: doc.updated_at as string } : {})
      .select('id')
    if (!claimed?.length) continue
    const r = await moveDocumentToProtocols({
      companyId,
      doc,
      userId: (doc.uploaded_by as string | null) ?? null,
      writerId: null,
    }).catch(e => ({ error: String(e), status: 500 }))
    if ('error' in r) {
      console.warn('[protocol-move] auto move failed', doc.id, r.error)
      continue
    }
    if (!r.existing) moved++
  }
  return moved
}
