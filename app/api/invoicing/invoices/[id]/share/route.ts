import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { appBaseUrl, ensureShareToken } from '@/lib/invoicing/invoice-email'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/** POST — publiczny link do podglądu faktury (tworzy go przy pierwszym użyciu). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  if (inv.status !== 'issued')
    return NextResponse.json({ error: 'Link jest dostępny dla wystawionej faktury' }, { status: 409 })
  const token = await ensureShareToken(id, inv.company_id, { renew: true })
  if (!token) return NextResponse.json({ error: 'Nie udało się utworzyć linku' }, { status: 500 })
  return NextResponse.json({ url: `${appBaseUrl(request.nextUrl.origin)}/f/${token}` })
}

/** DELETE — wyłącza link (stary przestaje działać; nowy powstanie przy kolejnym udostępnieniu). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  await createServiceRoleClient().from('sales_invoices').update({ share_token: null }).eq('id', id)
  return NextResponse.json({ ok: true })
}
