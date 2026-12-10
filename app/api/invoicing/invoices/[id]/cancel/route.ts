import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { LOCKED_KSEF_STATUSES } from '@/lib/invoicing/invoice-service'
import { loadInvoice } from '../shared'
import { processOfficeCancellation } from '@/lib/office-commission/server'
import { withdrawSalesInvoiceQuietly } from '@/lib/invoicing/misk-delivery'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/cancel — anuluje wystawioną fakturę, której nie wysłano do KSeF. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id, 'invoices')
  if (g.error) return g.error
  after(() => checkCompanyIfClosed(inv.company_id))
  if (LOCKED_KSEF_STATUSES.includes(inv.ksef_status)) {
    return NextResponse.json(
      { error: 'Faktury przyjętej przez KSeF nie można anulować. Wystaw fakturę korygującą do zera.' },
      { status: 409 },
    )
  }
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('sales_invoices')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return dbError(error.message)
  // Faktura biura z prowizją MiSK: prowizja wraca (anulowanie albo korekta faktury prowizyjnej)
  after(() => processOfficeCancellation(id).catch(e => console.error('[cancel] prowizja biura:', (e as Error).message)))
  // Nabywca w MiSK: faktura znika z jego Zakupów (albo zostaje z notatką, gdy już ją zapłacił / zaksięgował)
  after(() => withdrawSalesInvoiceQuietly(id, inv.number as string | null))
  return NextResponse.json({ ok: true })
}
