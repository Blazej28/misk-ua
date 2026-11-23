import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { extractDueDate } from '@/lib/invoicing/purchase-due'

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

  let xml: string | null = invoice.xml_content
  if (!xml) {
    const [{ data: company }, { data: integration }] = await Promise.all([
      supabase.from('companies').select('nip').eq('id', invoice.company_id).maybeSingle(),
      supabase
        .from('ksef_integrations')
        .select('access_token, refresh_token, token_valid_until')
        .eq('company_id', invoice.company_id)
        .maybeSingle(),
    ])
    if (!company?.nip) return NextResponse.json({ error: 'Firma bez NIP' }, { status: 400 })
    try {
      const client = createKsefClient({
        companyId: invoice.company_id,
        nip: company.nip,
        environment: 'production',
        authMethod: 'certificate',
        canReceiveInvoices: true,
        canSendInvoices: false,
      })
      if (integration?.access_token) {
        client.setTokens(integration.access_token, integration.refresh_token ?? '', integration.token_valid_until ?? new Date(0).toISOString())
      }
      if (!client.isTokenValid()) {
        const t = await client.authenticateXades(company.nip)
        client.setTokens(t.accessToken, t.refreshToken, t.validUntil)
        await supabase
          .from('ksef_integrations')
          .update({ access_token: t.accessToken, refresh_token: t.refreshToken, token_valid_until: t.validUntil })
          .eq('company_id', invoice.company_id)
      }
      xml = await client.downloadInvoiceXml(company.nip, invoice.ksef_number)
      await supabase
        .from('ksef_imported_invoices')
        .update({
          xml_content: xml,
          xml_downloaded_at: new Date().toISOString(),
          // Termin płatności z XML, o ile nie wpisano go wcześniej ręcznie
          ...(invoice.due_date ? {} : { due_date: extractDueDate(xml), due_date_checked_at: new Date().toISOString() }),
        })
        .eq('id', id)
    } catch (e: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const err = e as any
      const detail = err?.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionDescription
      return NextResponse.json({ error: `Nie udało się pobrać XML z KSeF: ${detail ?? err?.message}` }, { status: 502 })
    }
  }

  const download = request.nextUrl.searchParams.get('download') === '1'
  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      ...(download ? { 'Content-Disposition': `attachment; filename="${invoice.ksef_number}.xml"` } : {}),
    },
  })
}
