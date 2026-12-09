import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { accountantBlockedModule, ACCOUNTANT_HIDDEN_MESSAGE } from '@/lib/auth/accountant-hidden'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { mimeFromName } from '@/lib/files/mime'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { createProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { companyBasics, invoiceStatusFor } from '@/lib/invoicing/site-protocols-server'
import { moveDocumentToProtocols } from '@/lib/documents/protocol-move'
import { DP_T } from '@/lib/documents/protocol-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120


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

  if (action === 'move') {
    const off = await moduleDisabledMessage(companyId, 'site_protocols')
    if (off) return jsonError(403, off)
    if (accountantBlockedModule(g.access.role, 'site_protocols')) return jsonError(403, ACCOUNTANT_HIDDEN_MESSAGE)
    let writerId: string | null = null
    if (typeof body.writer_id === 'string' && body.writer_id) {
      const { data: w } = await supabase.from('protocol_writers').select('id, company_id, status').eq('id', body.writer_id).maybeSingle()
      if (!w || w.company_id !== companyId || w.status === 'revoked') return jsonError(400, DP_T.badWriter)
      writerId = w.id as string
    }
    const r = await moveDocumentToProtocols({ companyId, doc, userId: g.access.user.id, writerId })
    if ('error' in r) return jsonError(r.status, r.error)
    return NextResponse.json(r)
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
  return jsonError(400, DP_T.unknownAction)
}
