import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { promotePhotoPurchase } from '@/lib/documents/photo-purchase'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/documents/:id/to-purchase — zdjęcie faktury kosztowej / paragonu → faktura zakupowa z opisem AI
 * (pozycje, kategoria, projekt, płatność, karta sprawdzona na wyciągu). Zwraca { invoiceId } do otwarcia i opisania.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents' })
  if (g.error) return g.error
  const r = await promotePhotoPurchase(id, { force: true })
  if (r.ok) return NextResponse.json({ invoiceId: r.invoiceId })
  // Już powiązany (np. odczyt zakończył się w tle) – oddajemy istniejącą fakturę
  const { data: doc } = await createServiceRoleClient().from('documents').select('ksef_invoice_id').eq('id', id).maybeSingle()
  if (doc?.ksef_invoice_id) return NextResponse.json({ invoiceId: doc.ksef_invoice_id })
  return jsonError(r.skipped ? 409 : 422, r.error)
}
