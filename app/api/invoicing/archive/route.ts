import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/archive?company_id=…&year=2025&q=… — faktury przeniesione z poprzedniego programu
 * (nie są wysyłane do KSeF). payment=unpaid|retention: tylko do zapłaty / z kaucją do odzyskania.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('archived_invoices')
    .select(
      'id, invoice_type, number, issue_date, sale_date, due_date, counterparty_name, counterparty_nip, counterparty_address, net_amount, vat_amount, gross_amount, currency, corrected_number, items, source_format, file_name, batch_id, created_at, ksef_number, notes, payment_status, paid_amount, paid_at, retention_amount, retention_released_at',
    )
    .eq('company_id', companyId!)
    .eq('kind', 'sale')
    .order('issue_date', { ascending: false })
    .order('number', { ascending: false })
  const year = sp.get('year')
  if (year && /^\d{4}$/.test(year)) q = q.gte('issue_date', `${year}-01-01`).lte('issue_date', `${year}-12-31`)
  const pay = sp.get('payment')
  if (pay === 'unpaid') q = q.in('payment_status', ['unpaid', 'partial'])
  if (pay === 'retention') q = q.gt('retention_amount', 0).is('retention_released_at', null)
  const text = sp.get('q')?.trim()
  if (text) {
    const safe = text.replace(/[%,()*"\\:]/g, ' ')
    q = q.or(`number.ilike.%${safe}%,counterparty_name.ilike.%${safe}%,counterparty_nip.ilike.%${safe}%`)
  }
  const { data, error } = await allRows(q)
  if (error) return dbError(error.message)
  return NextResponse.json({ invoices: data ?? [] })
}
