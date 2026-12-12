import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const round2 = (v: number) => Math.round(v * 100) / 100

/**
 * GET /api/client/purchases-due?company_id=…
 * Kafelek „Do zapłaty” na pulpicie: niezapłacone faktury zakupowe (wszystkie miesiące) –
 * nieoznaczone jako zapłacone i bez pełnego dopasowania do operacji z wyciągu.
 * Lista od najbliższego terminu płatności; kwoty „do zapłaty” = brutto minus już zapłacone.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'accounting' })
  if (g.error) return g.error
  const role = g.access.isSuperAdmin ? 'company_owner' : g.access.role
  if (!canView(role, g.access.permissions, 'documents')) return NextResponse.json({ error: 'Brak dostępu do faktur kosztowych' }, { status: 403 })

  await ensureKsefExchangeRatesQuietly(companyId!)
  const { data, error } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('id, invoice_number, seller_name, issue_date, due_date, currency, gross_amount, gross_pln, paid_amount, payment_status')
    .eq('company_id', companyId!)
    .eq('subject_type', 'Subject2')
    .neq('payment_status', 'paid')
    .not('review_status', 'in', '(hidden,rejected)')
    .gt('gross_amount', 0)
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('issue_date', { ascending: true })
    .limit(1000)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })

  const today = new Date().toISOString().slice(0, 10)
  const invoices = (data ?? [])
    .map(r => {
      const gross = Number(r.gross_amount) || 0
      const remaining = round2(Math.max(0, gross - (Number(r.paid_amount) || 0)))
      const fx = gross ? (Number(r.gross_pln ?? gross) || 0) / gross : 1
      return {
        id: r.id as string,
        number: (r.invoice_number as string | null) ?? null,
        seller: (r.seller_name as string | null) ?? null,
        issue_date: (r.issue_date as string | null) ?? null,
        due_date: (r.due_date as string | null) ?? null,
        currency: (r.currency as string | null) || 'UAH',
        gross,
        remaining,
        remaining_pln: round2(remaining * fx),
        status: (r.payment_status as string | null) ?? 'unpaid',
        overdue: !!r.due_date && (r.due_date as string) < today,
      }
    })
    .filter(r => r.remaining > 0.005)

  const total = round2(invoices.reduce((s, r) => s + r.remaining_pln, 0))
  const overdue = invoices.filter(r => r.overdue)
  const next = invoices.find(r => r.due_date && !r.overdue)?.due_date ?? null
  return NextResponse.json({
    count: invoices.length,
    total,
    overdueCount: overdue.length,
    overdueTotal: round2(overdue.reduce((s, r) => s + r.remaining_pln, 0)),
    nextDue: next,
    invoices,
  })
}
