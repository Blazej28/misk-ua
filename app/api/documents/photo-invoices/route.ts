import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { promotePendingPhotoPurchases } from '@/lib/documents/photo-purchase'

export const dynamic = 'force-dynamic'
// W tle: odczyt AI zaległych zdjęć faktur zakupowych
export const maxDuration = 120

/**
 * GET /api/documents/photo-invoices?companyId=…&kind=sales|cost
 * Faktury ze zdjęć (WhatsApp, „Moje dokumenty”), których nie ma jeszcze w KSeF ani wśród wystawionych faktur:
 * - sales: sprzedaż bez faktury w aplikacji albo ze szkicem czekającym na zatwierdzenie,
 * - cost: zdjęcia faktur / paragonów, których AI jeszcze nie odczytało do faktury zakupowej (odczytane są na liście
 *   Zakupów jak faktury z KSeF). Otwarcie listy uruchamia w tle odczyt zaległych.
 * Duble (to samo zdjęcie drugi raz) i faktury już zastąpione przez KSeF / aplikację są pominięte.
 */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const kind = sp.get('kind') === 'cost' ? 'cost' : 'sales'
  const g = await requireCompanyAccess(companyId, { view: kind === 'sales' ? 'invoices' : 'documents' })
  if (g.error) return g.error
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString()
  const { data, error } = await createServiceRoleClient()
    .from('documents')
    .select('id, created_at, source, file_url, mime_type, document_type, ai_invoice_number, doc_date, counterparty, ai_contractor_nip, amount, currency, payment_method, sales_invoice_id, purchase_ai_at, purchase_ai_error, sales_invoice:sales_invoices(id, status, number)')
    .eq('company_id', companyId!)
    .in('document_type', kind === 'sales' ? ['sales_invoice'] : ['cost_invoice', 'receipt'])
    .is('duplicate_of', null)
    .is('ksef_invoice_id', null)
    .is('superseded_at', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) {
    // Baza bez migracji 095 – sekcja po prostu się nie pokazuje
    console.error('[photo-invoices]', error.message)
    return NextResponse.json({ documents: [] }, { headers: { 'Cache-Control': 'no-store' } })
  }
  if (kind === 'cost' && (data ?? []).length) after(() => promotePendingPhotoPurchases({ companyId: companyId!, max: 5 }).then(() => undefined))
  return NextResponse.json(
    {
      // Szkic wystawiony w aplikacji = faktura już jest na liście wystawionych
      documents: (data ?? []).filter(d => {
        const inv = d.sales_invoice as unknown as { status: string } | null
        return !inv || inv.status === 'draft'
      }),
      canInvoice: g.access.permissions.includes('invoices') },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
