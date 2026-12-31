import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { LOCKED_KSEF_STATUSES } from '@/lib/invoicing/invoice-service'
import { settledAdvances } from '@/lib/invoicing/advance-lock'
import { loadInvoice } from '../shared'
import { processOfficeCancellation } from '@/lib/office-commission/server'
import { withdrawSalesInvoiceQuietly } from '@/lib/invoicing/misk-delivery'
import { releaseSourceDocs } from '@/lib/invoicing/offer-store'
import { releaseModuleRecords } from '@/lib/modules/invoice-source-server'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/cancel — anuluje wystawioną fakturę, której nie wysłano do KSeF. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  after(() => checkCompanyIfClosed(inv.company_id))
  if (LOCKED_KSEF_STATUSES.includes(inv.ksef_status)) {
    return NextResponse.json(
      { error: 'Faktury przyjętej przez KSeF nie można anulować. Wystaw fakturę korygującą do zera.' },
      { status: 409 },
    )
  }
  const advanceId = inv.kind === 'ZAL' ? id : inv.kind === 'KOR_ZAL' ? String(inv.corrected_invoice_id) : null
  if (advanceId) {
    const final = (await settledAdvances(inv.company_id)).get(advanceId)
    if (final)
      return NextResponse.json(
        { error: `Ta zaliczka jest rozliczona fakturą końcową ${final}. Najpierw anuluj fakturę końcową.` },
        { status: 409 },
      )
  }
  const supabase = createServiceRoleClient()
  // Korekta bez faktury, którą poprawia, zostawiłaby w rejestrach samą różnicę
  const { data: kors, error: korErr } = await supabase
    .from('sales_invoices')
    .select('number')
    .eq('corrected_invoice_id', id)
    .eq('status', 'issued')
    .limit(1)
  if (korErr) return dbError(korErr.message)
  if (kors?.length)
    return NextResponse.json(
      { error: `Do tej faktury jest wystawiona korekta ${kors[0].number}. Najpierw anuluj korektę.` },
      { status: 409 },
    )
  const { error } = await supabase
    .from('sales_invoices')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return dbError(error.message)
  await releaseModuleRecords(inv.company_id, id)
  await releaseSourceDocs(inv.company_id, id)
  // Faktura biura z prowizją MiSK: prowizja wraca (anulowanie albo korekta faktury prowizyjnej)
  after(() => processOfficeCancellation(id).catch(e => console.error('[cancel] prowizja biura:', (e as Error).message)))
  // Nabywca w MiSK: faktura znika z jego Zakupów (albo zostaje z notatką, gdy już ją zapłacił / zaksięgował)
  after(() => withdrawSalesInvoiceQuietly(id, inv.number as string | null))
  return NextResponse.json({ ok: true })
}
