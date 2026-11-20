import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { countUnread } from '@/lib/messages/counts'

export const dynamic = 'force-dynamic'

/** GET /api/messages/unread?companyId= – liczba nieprzeczytanych wiadomości i dokumentów czekających na mój podpis. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const counts = await countUnread(createServiceRoleClient(), companyId!, g.access.user.id)
  return NextResponse.json({ success: true, ...counts }, { headers: { 'Cache-Control': 'no-store' } })
}
