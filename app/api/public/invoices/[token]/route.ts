import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { publicInvoicePayload } from '@/lib/invoicing/public-invoice'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/invoices/[token] — podgląd faktury z publicznego linku (bez logowania),
 * razem z protokołem odbioru, na podstawie którego ją wystawiono (podkładka dla odbiorcy).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!token || token.length < 16) return NextResponse.json({ error: 'Nieprawidłowy link' }, { status: 404 })
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('share_token', token).maybeSingle()
  if (!inv || inv.status === 'draft') return NextResponse.json({ error: 'Link wygasł albo jest nieprawidłowy' }, { status: 404 })
  return NextResponse.json(await publicInvoicePayload(inv as Record<string, unknown> & { id: string; company_id: string }, request.nextUrl.origin), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
