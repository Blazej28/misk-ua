import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/payment — body { paid: boolean }. Działa też dla faktur już w KSeF. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { paid?: boolean }
  const paid = !!body.paid
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('sales_invoices')
    .update({
      payment_status: paid ? 'paid' : 'unpaid',
      paid_amount: paid ? Number(inv.gross_total ?? 0) : 0,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
