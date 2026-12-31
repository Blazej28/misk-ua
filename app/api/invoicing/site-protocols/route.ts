import { NextRequest, NextResponse, after } from 'next/server'
import { autoMoveProtocolDocuments } from '@/lib/documents/protocol-move'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { autoLinkProtocolInvoices, protocolInvoices, invoiceStatusFor } from '@/lib/invoicing/site-protocols-server'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const LIST =
  'id, number, status, protocol_date, site, contract_number, client_name, net_total, invoice_id, ksef_invoice_id, company_id, submitted_at, approved_at, writer_id, signed_file, protocol_writers(name)'

/**
 * GET /api/invoicing/site-protocols?company_id=… — protokoły robót od protokolantów (bez szkiców,
 * których protokolant jeszcze nie wysłał). Najnowsze na górze.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, undefined, 'site_protocols')
  if (g.error) return g.error
  // Wystawione wcześniej faktury (ten sam NIP i dokładnie ta sama kwota netto) podpinają się same
  await autoLinkProtocolInvoices(companyId!).catch(() => 0)
  // Protokoły wgrane do „Moje dokumenty”, jeszcze nieprzeniesione: przenosimy w tle (pokażą się po odświeżeniu)
  after(() => autoMoveProtocolDocuments(companyId!).catch(() => 0))
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('site_protocols')
      .select(LIST)
      .eq('company_id', companyId!)
      .neq('status', 'draft')
      .order('protocol_date', { ascending: false })
      .order('number_seq', { ascending: false }),
  )
  if (error) return dbError(error.message)
  const invoices = await protocolInvoices(
    (data ?? []) as { id: string; company_id: string; invoice_id: string | null; ksef_invoice_id: string | null }[],
  )
  return NextResponse.json({
    protocols: (data ?? []).map(({ protocol_writers, signed_file, ...r }) => ({
      ...r,
      net_total: Number(r.net_total ?? 0),
      writer_name: (protocol_writers as unknown as { name: string } | null)?.name ?? null,
      has_signed_file: !!signed_file,
      invoice: invoices.get(r.id as string) ?? null,
    })),
  })
}
