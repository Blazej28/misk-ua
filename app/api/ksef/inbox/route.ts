import { NextRequest, NextResponse, after } from 'next/server'
import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox?company_id=…&direction=purchase|sale&review=…&payment=…&booking=…&q=…&from=…&to=…
 * Lista faktur pobranych z KSeF dla firmy + stan automatycznego pobierania.
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })

  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  if (!companyId) return NextResponse.json({ error: 'Brak company_id' }, { status: 400 })
  if (!(await hasCompanyAccess(user.id, companyId, user.role, undefined, 'accounting'))) {
    return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
  }

  const supabase = createServiceRoleClient()
  const direction = sp.get('direction') === 'sale' ? 'Subject1' : 'Subject2'

  let q = supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, ksef_number, invoice_number, issue_date, acquisition_date, seller_nip, seller_name, buyer_nip, buyer_identifier_value, buyer_name, net_amount, vat_amount, gross_amount, currency, subject_type, review_status, payment_status, paid_amount, booking_type, kpir_category, booking_date, notes, source, xml_downloaded_at, imported_at, approval_status, approval_step, approval_path_id',
    )
    .eq('company_id', companyId)
    .eq('subject_type', direction)
    .order('issue_date', { ascending: false })
    .limit(500)

  const review = sp.get('review')
  if (review && review !== 'all') q = q.eq('review_status', review)
  else q = q.neq('review_status', 'hidden')
  const payment = sp.get('payment')
  if (payment && payment !== 'all') q = q.eq('payment_status', payment)
  const booking = sp.get('booking')
  if (booking && booking !== 'all') q = q.eq('booking_type', booking)
  const from = sp.get('from')
  if (from) q = q.gte('issue_date', from)
  const to = sp.get('to')
  if (to) q = q.lte('issue_date', to)
  const text = sp.get('q')?.trim()
  if (text) {
    const safe = text.replace(/[%,()]/g, ' ')
    q = q.or(
      `invoice_number.ilike.%${safe}%,seller_name.ilike.%${safe}%,buyer_name.ilike.%${safe}%,seller_nip.ilike.%${safe}%,buyer_nip.ilike.%${safe}%,ksef_number.ilike.%${safe}%`,
    )
  }

  const [{ data, error }, { data: company }, { data: integration }, { data: runs }] = await Promise.all([
    q,
    supabase.from('companies').select('id, name, nip, invoicing_mode, purchase_month_rule').eq('id', companyId).maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select('connection_status, auto_sync_enabled, auto_sync_days_back, last_auto_sync_at, last_auto_sync_status, last_auto_sync_message, last_sync_at')
      .eq('company_id', companyId)
      .maybeSingle(),
    supabase
      .from('ksef_sync_runs')
      .select('started_at, finished_at, status, trigger, fetched_count, created_count, message')
      .eq('company_id', companyId)
      .order('started_at', { ascending: false })
      .limit(5),
  ])

  if (error) {
    return NextResponse.json(
      { error: safeErrorText(error?.message), hint: 'Czy uruchomiono scripts/006-etap1-ksef-pobieranie.sql?' },
      { status: 500 },
    )
  }

  // Nowe faktury zakupu (pobrane po utworzeniu ścieżki) trafiają na pasującą ścieżkę akceptacji
  if (direction === 'Subject2') after(() => startPendingPurchaseApprovalsQuietly(companyId))
  const invoices = (data ?? []).map(({ xml_downloaded_at, ...r }) => ({ ...r, has_xml: !!xml_downloaded_at }))
  return NextResponse.json({ invoices, company, integration, runs: runs ?? [] })
}
