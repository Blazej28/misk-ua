import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { lastCategoryBySeller, normalizeNip } from '@/lib/ksef/booking-hints'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox/booking-hints?company_id=…&nips=1234567890,…
 * Pamięć dostawcy do okna „Zaksięguj fakturę” (KPiR i ryczałt): kategoria, z którą ostatnio
 * zaksięgowano zakup od tego NIP-u w tej firmie. Odpowiedź: { hints: { [nip]: { kpir_category, count } } }.
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { permission: 'documents' }))) return apiError(403, 'forbidden')
  const nips = [
    ...new Set(
      (sp.get('nips') ?? '')
        .split(',')
        .map(normalizeNip)
        .filter(n => n.length >= 8),
    ),
  ].slice(0, 50)
  if (!nips.length) return NextResponse.json({ hints: {} })

  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('ksef_imported_invoices')
    .select('seller_nip, kpir_category, booking_date, issue_date')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('booking_type', 'cost')
    .not('kpir_category', 'is', null)
    .in('seller_nip', nips)
    .order('issue_date', { ascending: false })
    .limit(500)
  if (error) return NextResponse.json({ hints: {} })
  return NextResponse.json({ hints: lastCategoryBySeller(data ?? []) })
}
