import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { accountantBlockedModule, ACCOUNTANT_HIDDEN_MESSAGE } from '@/lib/auth/accountant-hidden'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { mimeFromName } from '@/lib/files/mime'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { createProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { cleanItem, protocolNet, type SiteProtocolItem } from '@/lib/invoicing/site-protocols'
import { autoLinkProtocolInvoices, companyBasics, contractorByNip, insertSiteProtocol, writerForClient, invoiceStatusFor, safeFileName, SIGNED_BUCKET } from '@/lib/invoicing/site-protocols-server'
import { DP_T } from '@/lib/documents/protocol-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const isoDate = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null)

/**
 * POST /api/documents/:id/protocol – protokół (albo „Inny dokument”) z „Moje dokumenty”:
 *  { action: 'invoice' } – „Wystaw fakturę na podstawie”: AI czyta plik jak „Z protokołu (AI)” i tworzy SZKIC
 *     faktury sprzedaży (nic się nie wystawia ani nie wysyła). Dokument dostaje rodzaj „Protokół” i link do szkicu.
 *  { action: 'move', writer_id? } – „Przenieś do Protokołów”: nowy protokół w Faktury → Protokoły od protokolantów
 *     (dane z odczytu AI, plik jako podpisany skan), do zatwierdzenia; opcjonalnie przypisany protokolantowi.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'invoices' })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, DP_T.noCompany)
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = body.action
  if (action !== 'invoice' && action !== 'move') return jsonError(400, DP_T.unknownAction)

  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('documents').select('*').eq('id', id).maybeSingle()
  if (!doc) return jsonError(404, DP_T.notFound)
  if (doc.ksef_invoice_id) return jsonError(409, DP_T.isPurchase)

  if (action === 'invoice' && doc.sales_invoice_id) {
    // Szkic / faktura już jest (i nie jest anulowana): nie tworzymy drugiej
    const inv = (await invoiceStatusFor([doc.sales_invoice_id])).get(doc.sales_invoice_id)
    if (inv && inv.status !== 'cancelled') return NextResponse.json({ invoiceId: doc.sales_invoice_id, existing: true })
  }

  let writerId: string | null = null
  if (action === 'move') {
    const off = await moduleDisabledMessage(companyId, 'site_protocols')
    if (off) return jsonError(403, off)
    if (accountantBlockedModule(g.access.role, 'site_protocols')) return jsonError(403, ACCOUNTANT_HIDDEN_MESSAGE)
    // Ten plik już jest w Protokołach: nie robimy drugiego
    const { data: existing } = await supabase
      .from('site_protocols')
      .select('id, number')
      .eq('company_id', companyId)
      .eq('signed_file->>document_id', id)
      .limit(1)
      .maybeSingle()
    if (existing) return NextResponse.json({ protocolId: existing.id, number: existing.number, existing: true })
    if (typeof body.writer_id === 'string' && body.writer_id) {
      const { data: w } = await supabase.from('protocol_writers').select('id, company_id, status').eq('id', body.writer_id).maybeSingle()
      if (!w || w.company_id !== companyId || w.status === 'revoked') return jsonError(400, DP_T.badWriter)
      writerId = w.id as string
    }
  }

  if (!doc.file_path && !doc.file_url) return jsonError(400, DP_T.noFile)
  const file = await documentFileBytes(doc)
  if (!file) return jsonError(502, DP_T.downloadFailed)
  const name = String(doc.original_file_name || doc.file_name || 'protokol').slice(0, 200)
  const norm = (m: string | null | undefined) => String(m ?? '').toLowerCase().split(';')[0].trim().replace('image/jpg', 'image/jpeg')
  const mime = [doc.mime_type, file.mime, mimeFromName(name)].map(norm).find(m => PROTOCOL_FILE_TYPES.includes(m)) ?? ''
  if (!PROTOCOL_FILE_TYPES.includes(mime)) return jsonError(400, DP_T.badType)

  const company = await companyBasics(companyId)
  const reading = await readProtocol({ file: { bytes: file.bytes, mime }, company, companyId })
  if ('error' in reading) return jsonError(422, reading.error)
  if (reading.is_invoice && !reading.is_protocol) return jsonError(422, DP_T.isInvoice)

  const now = new Date().toISOString()
  // Rodzaj „Protokół” (gdy AI wcześniej dało „Inny dokument”)
  const markProtocol = async (extra: Record<string, unknown> = {}) => {
    const patch: Record<string, unknown> = { updated_at: now, ...extra }
    if (!['protocol', 'sales_invoice'].includes(String(doc.document_type))) patch.document_type = 'protocol'
    await supabase.from('documents').update(patch).eq('id', id)
  }

  if (action === 'invoice') {
    if (!reading.items.length) return jsonError(422, DP_T.noItems)
    const draft = await createProtocolDraft({
      companyId,
      userId: g.access.user.id,
      reading,
      file: { bytes: file.bytes, mime, name },
      strictProject: !doc.project_id,
    })
    if ('error' in draft) return jsonError(400, draft.error)
    await markProtocol({ sales_invoice_id: draft.invoiceId })
    return NextResponse.json({ invoiceId: draft.invoiceId, summary: draft.summary })
  }

  // „Przenieś do Protokołów”: plik jako podpisany skan (w magazynie protokołów), dane z odczytu
  const path = `${companyId}/site-protocols/from-documents/${crypto.randomUUID().slice(0, 8)}/${safeFileName(name)}`
  const { error: upErr } = await supabase.storage.from(SIGNED_BUCKET).upload(path, file.bytes, { contentType: mime, upsert: false })
  if (upErr) return jsonError(500, DP_T.uploadFailed)
  const items = reading.items.map(i => cleanItem(i)).filter((i): i is SiteProtocolItem => !!i)
  const hasWork = items.some(i => i.net > 0)
  if (!hasWork && !writerId) {
    await supabase.storage.from(SIGNED_BUCKET).remove([path]).catch(() => undefined)
    return jsonError(422, DP_T.noItemsMove)
  }
  // Nazwa zleceniodawcy z kartoteki (ta sama co na fakturach), gdy NIP się zgadza
  const known = await contractorByNip(companyId, reading.buyer_nip)
  // Bez wybranego protokolanta: trafia do protokolanta tego zleceniodawcy (jedynego albo oznaczonego jako „jedyny”)
  if (!writerId) writerId = await writerForClient(companyId, reading.buyer_nip, false)
  const protocolDate = isoDate(reading.protocol_date) ?? isoDate(doc.doc_date) ?? now.slice(0, 10)
  const made = await insertSiteProtocol({
    company_id: companyId,
    writer_id: writerId,
    created_by: g.access.user.id,
    project_id: doc.project_id ?? null,
    // Bez prac do zafakturowania protokolant dostaje go „do poprawy” (uzupełni prace ze skanu)
    status: hasWork ? 'submitted' : 'rejected',
    reject_reason: hasWork ? null : DP_T.fillFromScan,
    submitted_at: hasWork ? now : null,
    protocol_date: protocolDate,
    site: reading.site,
    contract_number: reading.contract_number,
    period_from: isoDate(reading.period_from),
    period_to: isoDate(reading.period_to),
    client_name: known?.name ?? reading.buyer_name,
    client_nip: reading.buyer_nip,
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
    await supabase.storage.from(SIGNED_BUCKET).remove([path]).catch(() => undefined)
    return jsonError(500, made.error)
  }
  await markProtocol()
  // Stary protokół: faktura mogła być już wystawiona – podpinamy ją od razu (ten sam NIP i ta sama kwota netto)
  let invoiceNumber: string | null = null
  if (hasWork) {
    await autoLinkProtocolInvoices(companyId).catch(() => 0)
    const { data: after } = await supabase.from('site_protocols').select('invoice_id').eq('id', made.id).maybeSingle()
    if (after?.invoice_id) invoiceNumber = (await invoiceStatusFor([after.invoice_id as string])).get(after.invoice_id as string)?.number ?? null
  }
  return NextResponse.json({ protocolId: made.id, number: made.number, needsWriter: !hasWork, writerAssigned: !!writerId, invoiceNumber })
}
