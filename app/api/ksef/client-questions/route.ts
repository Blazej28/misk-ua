import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { getKsefOfficeFeatures } from '@/lib/ksef/office-features-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/client-questions?company_id=… – Panel klienta → „Księgowa pyta o fakturę z KSeF”:
 * faktury zakupowe z KSeF, o które księgowa zapytała, a klient jeszcze nie odpowiedział,
 * oraz pytania programu „Czy to zakup firmy?” (own_check).
 */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const companyId = request.nextUrl.searchParams.get('company_id') ?? ''
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(u.user, companyId, { view: 'accounting' }))) return apiError(403, 'company_forbidden')
  const db = createServiceRoleClient()
  const COLS =
    'id, invoice_number, seller_name, seller_nip, gross_amount, currency, issue_date, client_question, client_question_at, client_question_by'
  // „Czy to zakup firmy?”: zapłacona faktura z KSeF, której płatności nie ma na koncie firmy (pyta program)
  const own = await db
    .from('ksef_imported_invoices')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('own_check', 'ask')
    .is('client_question_at', null)
    .not('review_status', 'in', '(rejected,hidden)')
    .order('issue_date', { ascending: false })
    .limit(50)
  if (own.error)
    return NextResponse.json(
      { error: safeErrorText(own.error.message) },
      { status: safeErrorStatus(own.error.message) },
    )
  const ownItems = (own.data ?? []).map(r => ({ ...r, own_check: true }))
  if (!(await getKsefOfficeFeatures(db)).askClient) return NextResponse.json({ items: ownItems })
  const { data, error } = await db
    .from('ksef_imported_invoices')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .not('client_question_at', 'is', null)
    .is('client_answer_at', null)
    .order('client_question_at', { ascending: false })
    .limit(50)
  // Bez migracji 422 (brak kolumn) – karta po prostu się nie pokazuje
  if (error?.code === '42703') return NextResponse.json({ items: ownItems })
  // Inny błąd to nie „brak pytań”: Panel klienta pokaże, że nie udało się sprawdzić
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ items: [...(data ?? []), ...ownItems] })
}
