import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { shareLinkExpired } from '@/lib/invoicing/share-link'

export const dynamic = 'force-dynamic'

/** GET — XML e-faktury z publicznego linku (tylko faktura przyjęta w KSeF). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!token || token.length < 16) return apiError(404, 'invalid_link')
  const { data: inv } = await createServiceRoleClient()
    .from('sales_invoices')
    .select('number, xml_content, ksef_status, share_token_expires_at, issue_date, payment_status')
    .eq('share_token', token)
    .maybeSingle()
  if (!inv?.xml_content || shareLinkExpired(inv) || inv.ksef_status !== 'accepted') return NextResponse.json({ error: 'Brak XML' }, { status: 404 })
  const name = `${String(inv.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`
  return new NextResponse(String(inv.xml_content), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` },
  })
}
