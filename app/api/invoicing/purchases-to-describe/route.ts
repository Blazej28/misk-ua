import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/purchases-to-describe?companyId=…
 * Faktury i paragony ze zdjęć od pracowników czekające na opis fakturzystki (uprawnienie „Faktury”):
 * kto przysłał, co AI odczytało i jaki projekt proponuje.
 */
export async function GET(request: NextRequest) {
  const companyId = new URL(request.url).searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { permission: 'invoices' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, invoice_number, issue_date, seller_name, gross_amount, currency, ai_description, notes, submitted_by, created_at, suggested_project_id, payment_method, refund_status, suggested:projects!suggested_project_id(id, name)',
    )
    .eq('company_id', companyId!)
    .eq('description_status', 'to_describe')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) {
    // Baza bez migracji 103
    console.error('[purchases-to-describe]', error.message)
    return NextResponse.json({ invoices: [] }, { headers: { 'Cache-Control': 'no-store' } })
  }
  // Podpowiedzi zapowiedzi zakupów (pracownik zgłosił zakup głosówką / wiadomością)
  const invIds = (data ?? []).map(r => r.id)
  const { data: notices } = invIds.length
    ? await supabase
        .from('purchase_notices')
        .select('id, invoice_id, user_name, seller, gross_amount, project_id')
        .in('invoice_id', invIds)
        .eq('status', 'suggested')
    : { data: [] }
  const noticeOf = new Map((notices ?? []).map(n => [n.invoice_id as string, n]))
  const ids = [...new Set((data ?? []).map(r => r.submitted_by).filter(Boolean))] as string[]
  const { data: users } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] }
  const names = new Map((users ?? []).map(u => [u.id as string, u.name as string]))
  return NextResponse.json(
    {
      invoices: (data ?? []).map(r => ({
        ...r,
        submitted_by_name: r.submitted_by ? (names.get(r.submitted_by) ?? null) : null,
        notice: noticeOf.get(r.id) ?? null,
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
