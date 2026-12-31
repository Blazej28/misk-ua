import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { KSEF_OTHER_ROLES } from '@/lib/ksef/subjects'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * Faktury z KSeF, w których firma jest „podmiotem innym” (Subject3) albo „podmiotem upoważnionym” (SubjectAuthorized).
 * Nie liczą się same jako koszt ani VAT do odliczenia – czekają na decyzję w Fakturach → Zakupy.
 *
 * GET  ?companyId=…                                   — lista (bez ukrytych)
 * POST { company_id, id, action: 'purchase' | 'hide' } — „Przenieś do zakupów” albo „Ukryj”
 */
export async function GET(request: NextRequest) {
  const companyId = new URL(request.url).searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { permission: 'invoices' })
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select(
      'id, ksef_number, invoice_number, issue_date, seller_name, seller_nip, buyer_name, buyer_nip, net_amount, vat_amount, gross_amount, currency, subject_type',
    )
    .eq('company_id', companyId!)
    .in('subject_type', KSEF_OTHER_ROLES)
    .neq('review_status', 'hidden')
    .order('issue_date', { ascending: false })
    .limit(300)
  if (error) {
    // Baza bez migracji 107
    console.error('[ksef/other-subjects]', error.message)
    return NextResponse.json({ invoices: [] }, { headers: { 'Cache-Control': 'no-store' } })
  }
  return NextResponse.json({ invoices: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId ?? null, { permission: 'invoices', write: true })
  if (g.error) return g.error
  const action = body.action
  if (!body.id || (action !== 'purchase' && action !== 'hide')) {
    return apiError(400, 'invalid_data')
  }
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('ksef_imported_invoices')
    .select('id, subject_type')
    .eq('id', body.id)
    .eq('company_id', companyId!)
    .maybeSingle()
  if (!row || !(KSEF_OTHER_ROLES as string[]).includes(row.subject_type)) {
    return NextResponse.json({ error: 'Nie znaleziono faktury podmiotu innego / upoważnionego' }, { status: 404 })
  }
  // „Przenieś do zakupów”: od teraz zwykła faktura zakupowa (opis, kategoria, KPiR, VAT); rola w KSeF zostaje w ksef_role
  const patch = action === 'purchase' ? { subject_type: 'Subject2', review_status: 'new' } : { review_status: 'hidden' }
  const { error } = await supabase.from('ksef_imported_invoices').update(patch).eq('id', row.id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ success: true })
}
