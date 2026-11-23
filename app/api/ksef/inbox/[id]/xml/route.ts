import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { ensureInvoiceXml } from '@/lib/ksef/invoice-xml'

export const maxDuration = 60

/**
 * GET /api/ksef/inbox/[id]/xml[?download=1]
 * Zwraca XML faktury (FA). Przy pierwszym wywołaniu pobiera go z KSeF
 * i zapisuje w ksef_imported_invoices.xml_content.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select('id, company_id, ksef_number, xml_content, due_date')
    .eq('id', id)
    .maybeSingle()
  if (!invoice) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  if (!(await hasCompanyAccess(user.id, invoice.company_id, user.role, undefined, 'accounting'))) {
    return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  }

  let xml: string
  try {
    xml = await ensureInvoiceXml(invoice)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }

  const download = request.nextUrl.searchParams.get('download') === '1'
  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      ...(download ? { 'Content-Disposition': `attachment; filename="${invoice.ksef_number}.xml"` } : {}),
    },
  })
}
