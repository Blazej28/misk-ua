import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { publicInvoicePayload } from '@/lib/invoicing/public-invoice'
import { shareLinkExpired } from '@/lib/invoicing/share-link'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/invoices/[token] — podgląd faktury z publicznego linku (bez logowania),
 * razem z protokołem odbioru, na podstawie którego ją wystawiono (podkładka dla odbiorcy).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!token || token.length < 16) return apiError(404, 'invalid_link')
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('share_token', token).maybeSingle()
  if (!inv || inv.status === 'draft' || shareLinkExpired(inv)) return NextResponse.json({ error: 'Link wygasł albo jest nieprawidłowy' }, { status: 404 })
  return NextResponse.json(await publicInvoicePayload(inv as Record<string, unknown> & { id: string; company_id: string }, request.nextUrl.origin), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
