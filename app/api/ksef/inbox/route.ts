import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse, after } from 'next/server'
import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { getEffectiveKsefOfficeFeatures } from '@/lib/ksef/office-features-server'
import { isCompanyAccountant } from '@/lib/braki/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox?company_id=…&direction=purchase|sale&review=…&payment=…&booking=…&q=…&from=…&to=…
 * Lista faktur pobranych z KSeF dla firmy + stan automatycznego pobierania.
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')

  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { view: 'accounting' }))) {
    return apiError(403, 'company_forbidden')
  }

  const supabase = createServiceRoleClient()
  const direction = sp.get('direction') === 'sale' ? 'Subject1' : 'Subject2'

  const LIST_COLS =
    'id, company_id, ksef_number, invoice_number, issue_date, acquisition_date, seller_nip, seller_name, buyer_nip, buyer_identifier_value, buyer_name, net_amount, vat_amount, gross_amount, currency, subject_type, review_status, payment_status, paid_amount, booking_type, kpir_category, booking_date, notes, source, xml_downloaded_at, imported_at, approval_status, approval_step, approval_path_id'
  const NOT_MINE_COLS =
    'origin, own_check, not_mine_at, not_mine_by_name, not_mine_reason, not_mine_note, not_mine_confirmed_at'
  const listQuery = (cols: string) => {
    let q = supabase
      .from('ksef_imported_invoices')
      .select(cols)
      .eq('company_id', companyId)
      .eq('subject_type', direction)
      .order('issue_date', { ascending: false })
      .limit(500)

    const review = sp.get('review')
    // „Zgłoszone: to nie nasza” – czekają na potwierdzenie księgowej
    if (review === 'not_mine') q = q.not('not_mine_at', 'is', null).is('not_mine_confirmed_at', null)
    else if (review && review !== 'all') q = q.eq('review_status', review)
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
      const safe = text.replace(/[%,()*"\\:]/g, ' ')
      q = q.or(
        `invoice_number.ilike.%${safe}%,seller_name.ilike.%${safe}%,buyer_name.ilike.%${safe}%,seller_nip.ilike.%${safe}%,buyer_nip.ilike.%${safe}%,ksef_number.ilike.%${safe}%`,
      )
    }
    return q
  }
  // gl_account (konto przy pełnej księgowości) z migracji 323, pytanie do klienta z migracji 422;
  // bez nich lista jak dotąd
  const withAccount = async () => {
    const q422 = await listQuery(
      `${LIST_COLS}, gl_account, client_question, client_question_at, client_answer, client_answer_known, client_answer_at, ${NOT_MINE_COLS}`,
    )
    if (!q422.error) return q422
    const r = await listQuery(`${LIST_COLS}, gl_account`)
    return r.error ? await listQuery(LIST_COLS) : r
  }

  const [
    { data, error },
    { data: company },
    { data: integration },
    { data: runs },
    { data: oldestRow },
    features,
    accountant,
  ] = await Promise.all([
    withAccount(),
    supabase
      .from('companies')
      .select('id, name, nip, invoicing_mode, purchase_month_rule')
      .eq('id', companyId)
      .maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select(
        'connection_status, auto_sync_enabled, auto_sync_days_back, last_auto_sync_at, last_auto_sync_status, last_auto_sync_message, last_sync_at',
      )
      .eq('company_id', companyId)
      .maybeSingle(),
    supabase
      .from('ksef_sync_runs')
      .select('started_at, finished_at, status, trigger, fetched_count, created_count, message')
      .eq('company_id', companyId)
      .order('started_at', { ascending: false })
      .limit(5),
    // Najstarsza pobrana faktura tego rodzaju (bez filtrów) – ekran podpowiada „Pobierz wcześniejsze”
    supabase
      .from('ksef_imported_invoices')
      .select('issue_date')
      .eq('company_id', companyId)
      .eq('subject_type', direction)
      .not('issue_date', 'is', null)
      .order('issue_date', { ascending: true })
      .limit(1)
      .maybeSingle(),
    getEffectiveKsefOfficeFeatures(supabase, user.id).then(f => f.effective),
    isCompanyAccountant(user, companyId),
  ])

  if (error) {
    return NextResponse.json(
      { error: safeErrorText(error?.message), hint: 'Czy uruchomiono scripts/006-etap1-ksef-pobieranie.sql?' },
      { status: safeErrorStatus(error?.message) },
    )
  }

  // Nowe faktury zakupu (pobrane po utworzeniu ścieżki) trafiają na pasującą ścieżkę akceptacji
  if (direction === 'Subject2') after(() => startPendingPurchaseApprovalsQuietly(companyId))
  const invoices = ((data ?? []) as unknown as Record<string, unknown>[]).map(({ xml_downloaded_at, ...r }) => ({
    ...r,
    has_xml: !!xml_downloaded_at,
  }))
  return NextResponse.json({
    invoices,
    company,
    integration,
    runs: runs ?? [],
    oldest_issue_date: (oldestRow?.issue_date as string | null | undefined) ?? null,
    // „Nie znam tej faktury → zapytaj klienta”: tylko faktury zakupu, tylko księgowa firmy, gdy funkcja włączona
    ask_client: direction === 'Subject2' && features.askClient && accountant,
  })
}
