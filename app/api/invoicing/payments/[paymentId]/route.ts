import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { recalcPayments, refOfPayment } from '@/lib/invoicing/payments'

export const dynamic = 'force-dynamic'

/** DELETE /api/invoicing/payments/[paymentId] — usuwa wpłatę i przelicza fakturę; przelew z wyciągu wraca do rozliczenia. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params
  const supabase = createServiceRoleClient()
  const { data: p, error: readErr } = await supabase
    .from('sales_invoice_payments')
    .select('id, company_id, invoice_id, ksef_invoice_id, archived_invoice_id, bank_transaction_id')
    .eq('id', paymentId)
    .maybeSingle()
  if (readErr) return dbError(readErr.message)
  if (!p) return NextResponse.json({ error: 'Nie znaleziono wpłaty' }, { status: 404 })
  const g = await guardCompany(p.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  // Wpłata z wyciągu: ta sama transakcja bazy zwalnia przelew, żeby dało się go połączyć ponownie
  const { error } = p.bank_transaction_id
    ? await supabase.rpc('misk_delete_bank_payment', { p_payment: paymentId, p_company: p.company_id })
    : await supabase.from('sales_invoice_payments').delete().eq('id', paymentId)
  if (error) return dbError(error.message)
  // Także faktura z archiwum poprzedniego programu – bez przeliczenia zostawała „zapłacona” po usunięciu wpłaty (AR1-N03)
  const ref = refOfPayment(p)
  let updated
  try {
    updated = ref ? await recalcPayments(ref) : null
  } catch (e) {
    return dbError((e as Error).message)
  }
  return NextResponse.json({ ok: true, invoice: updated })
}
