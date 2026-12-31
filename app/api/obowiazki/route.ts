import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { todayInPoland } from '@/lib/insurance/reminders'
import { daysBetween } from '@/lib/compliance/engine'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }
const OPEN = ['todo', 'needs_review', 'reported']

/**
 * GET /api/obowiazki?company_id= – otwarte obowiązki firmy z terminami (company_obligations), do karty
 * „Obowiązki i terminy” w Panelu klienta. Widzą je osoby z dostępem do firmy, także księgowa. Tylko odczyt.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { ownOnly: true })
  if (g.error) return g.error
  // Rola „Pracownik” nie widzi podatków i terminów firmy (przegląd 15.12, B-09)
  if (g.access.ownOnly) return NextResponse.json({ items: [] }, { headers: NO_STORE })
  const { data, error } = await createServiceRoleClient()
    .from('company_obligations')
    .select('id, rule_code, title, stage, due_date, recommended_date, status')
    .eq('company_id', companyId!)
    .in('status', OPEN)
    .order('due_date', { ascending: true, nullsFirst: false })
    .limit(50)
  if (error) return NextResponse.json({ items: [] }, { headers: NO_STORE })
  const today = todayInPoland()
  const items = (data ?? []).map(r => {
    const daysLeft = r.due_date ? daysBetween(today, r.due_date as string) : null
    return { ...r, daysLeft, overdue: daysLeft !== null && daysLeft < 0 && r.status !== 'reported' }
  })
  return NextResponse.json({ items }, { headers: NO_STORE })
}
