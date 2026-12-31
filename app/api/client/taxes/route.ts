import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { bankVisibility, filterTxQuery } from '@/lib/bank/accountant-visibility'
import { taxAuthorityFromText } from '@/lib/taxes/classify'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/**
 * GET /api/client/taxes?company_id=…&months=24 — sekcja „Podatki i ZUS”:
 * dokumenty ZUS / urzędów (z „Moje dokumenty”) i płatności do ZUS / urzędów z wyciągów bankowych.
 * Płatności widzi tylko osoba z dostępem do finansów.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const months = Math.min(60, Math.max(1, Number(request.nextUrl.searchParams.get('months')) || 24))
  const since = new Date()
  since.setMonth(since.getMonth() - months)
  const sinceIso = since.toISOString().slice(0, 10)

  const supabase = createServiceRoleClient()
  const canFinance = g.access.isSuperAdmin || canView(g.access.role ?? '', g.access.permissions, 'finance')

  const docsQuery = supabase
    .from('documents')
    .select(
      'id, file_name, file_url, mime_type, document_type, description, amount, currency, doc_date, counterparty, tax_authority, verification_status, verification_note, bank_transaction_id, created_at',
    )
    .eq('company_id', companyId!)
    .not('tax_authority', 'is', null)
    .order('created_at', { ascending: false })
    .limit(500)

  const txQuery = canFinance
    ? allRows(
        filterTxQuery(
          supabase
            .from('bank_transactions')
            .select('id, booking_date, amount, currency, counterparty_name, title, status')
            .eq('company_id', companyId!),
          await bankVisibility(companyId!, g.access),
        )
          .gte('booking_date', sinceIso)
          .order('booking_date', { ascending: false }),
      )
    : null

  const [docs, txs] = await Promise.all([docsQuery, txQuery])
  if (docs.error) {
    console.error('[client/taxes] documents', docs.error)
    return NextResponse.json({ success: false, error: 'Nie udało się pobrać dokumentów' }, { status: 500 })
  }

  const transactions = (txs?.data ?? [])
    .map(t => ({ ...t, amount: Number(t.amount), authority: taxAuthorityFromText(t.counterparty_name, t.title) }))
    .filter(t => t.authority !== null)

  return NextResponse.json(
    {
      success: true,
      canFinance,
      documents: (docs.data ?? []).map(d => ({ ...d, amount: d.amount === null ? null : Number(d.amount) })),
      transactions,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
