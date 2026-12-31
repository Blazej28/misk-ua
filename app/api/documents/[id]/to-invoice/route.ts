import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { draftPhotoSale } from '@/lib/documents/photo-review'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/documents/:id/to-invoice — szkic faktury sprzedaży ze zdjęcia faktury wystawionej poza aplikacją
 * (oryginalny numer, pozycje i płatność z odczytu AI) – ręcznie, np. po błędzie automatycznego odczytu.
 * Nie wystawia i nie wysyła do KSeF. Zwraca { invoiceId } (także istniejący szkic / fakturę, gdy już jest).
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'invoices', write: true })
  if (g.error) return g.error
  if (!g.companyId) return apiError(400, 'document_not_in_company')
  const sb = createServiceRoleClient()
  const linked = async () => {
    const { data: doc } = await sb
      .from('documents')
      .select('sales_invoice_id, ksef_invoice_id')
      .eq('id', id)
      .maybeSingle()
    return doc
  }
  const before = await linked()
  if (before?.sales_invoice_id) return NextResponse.json({ invoiceId: before.sales_invoice_id })
  const r = await draftPhotoSale(id, { force: true, autoIssue: false })
  if (r.ok) return NextResponse.json({ invoiceId: r.invoiceId, warnings: r.doubts })
  const after = await linked()
  if (after?.sales_invoice_id) return NextResponse.json({ invoiceId: after.sales_invoice_id })
  if (after?.ksef_invoice_id) return jsonError(409, 'Ta faktura jest już w KSeF – jest na liście faktur sprzedaży.')
  return jsonError(r.skipped ? 409 : 422, r.error)
}
