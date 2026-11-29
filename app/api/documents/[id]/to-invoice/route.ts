import { NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { createPhotoSalesDraft, readSalesInvoicePhoto } from '@/lib/invoicing/invoice-photo'
import { applyInvoiceMatch, findInvoiceMatch } from '@/lib/documents/invoice-match'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/documents/:id/to-invoice — szkic faktury sprzedaży ze zdjęcia faktury wystawionej poza aplikacją
 * (oryginalny numer, pozycje i płatność z odczytu AI). Nie wystawia i nie wysyła do KSeF – robi to użytkownik w szkicu.
 * Zwraca { invoiceId } (także istniejący szkic / fakturę, gdy już jest).
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'invoices' })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, 'Dokument nie jest przypisany do firmy')
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, company_id, document_type, file_path, mime_type, ai_invoice_number, ai_contractor_nip, amount, sales_invoice_id')
    .eq('id', id)
    .single()
  if (!doc) return jsonError(404, 'Nie znaleziono')
  if (doc.sales_invoice_id) {
    const { data: inv } = await supabase.from('sales_invoices').select('id').eq('id', doc.sales_invoice_id).maybeSingle()
    if (inv) return NextResponse.json({ invoiceId: inv.id })
  }
  const match = await findInvoiceMatch(doc)
  if (match.sales || match.ksef) {
    await applyInvoiceMatch(doc, match)
    if (match.sales) return NextResponse.json({ invoiceId: match.sales.id })
    return jsonError(409, `Ta faktura jest już w KSeF (${match.ksef!.ksefNumber}) – jest na liście faktur sprzedaży.`)
  }
  if (!doc.file_path) return jsonError(400, 'Dokument nie ma pliku')
  let bytes: Uint8Array
  let mime = doc.mime_type || 'image/jpeg'
  try {
    const f = await get(doc.file_path, { access: 'private' })
    if (!f || f.statusCode !== 200) return jsonError(404, 'Nie znaleziono pliku')
    mime = f.blob.contentType || mime
    bytes = new Uint8Array(await new Response(f.stream).arrayBuffer())
  } catch (e) {
    console.error('[to-invoice] plik:', (e as Error).message)
    return jsonError(500, 'Nie udało się odczytać pliku')
  }
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).single()
  const reading = await readSalesInvoicePhoto({ file: { bytes, mime }, company: { name: company?.name ?? '', nip: company?.nip ?? null }, companyId })
  if ('error' in reading) return jsonError(422, reading.error)
  if (!reading.number && doc.ai_invoice_number) reading.number = doc.ai_invoice_number
  const draft = await createPhotoSalesDraft({
    companyId,
    userId: g.access.user.id,
    reading,
    documentId: doc.id,
    via: 'app',
    file: { bytes, mime, name: `faktura-${doc.ai_invoice_number ?? 'zdjecie'}` },
  })
  if ('error' in draft) return jsonError(400, draft.error)
  return NextResponse.json({ invoiceId: draft.invoiceId, warnings: draft.line.warnings })
}
