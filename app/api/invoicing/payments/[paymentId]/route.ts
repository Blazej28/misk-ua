import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { recalcPayments } from '@/lib/invoicing/payments'

export const dynamic = 'force-dynamic'

/** DELETE /api/invoicing/payments/[paymentId] — usuwa wpłatę i przelicza fakturę. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase
    .from('sales_invoice_payments')
    .select('id, company_id, invoice_id, ksef_invoice_id')
    .eq('id', paymentId)
    .maybeSingle()
  if (!p) return NextResponse.json({ error: 'Nie znaleziono wpłaty' }, { status: 404 })
  const g = await guardCompany(p.company_id, 'invoices')
  if (g.error) return g.error
  const { error } = await supabase.from('sales_invoice_payments').delete().eq('id', paymentId)
  if (error) return dbError(error.message)
  const ref = p.invoice_id ? { source: 'app' as const, id: p.invoice_id } : { source: 'ksef' as const, id: p.ksef_invoice_id as string }
  const updated = await recalcPayments(ref)
  return NextResponse.json({ ok: true, invoice: updated })
}
