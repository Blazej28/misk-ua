import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { supportAccessLabel } from '@/lib/support-access'

/**
 * GET /api/team/support-access?companyId=… → dziennik wejść obsługi MiSK (superadmina) w tę firmę.
 * Widzi go Właściciel i Administrator firmy (regulamin § 10a). Ostatnie 200 wpisów.
 */
export async function GET(request: NextRequest) {
  const { access, error } = await getTeamAccess(request.nextUrl.searchParams.get('companyId'))
  if (error) return error
  if (!access.canManage) return forbidden('Dziennik dostępu widzi właściciel lub administrator firmy')

  const supabase = createServiceRoleClient()
  const { data, error: dbError } = await supabase
    .from('company_admin_events')
    .select('id, created_at, actor_name, details')
    .eq('company_id', access.company.id)
    .eq('action', 'superadmin_access')
    .order('created_at', { ascending: false })
    .limit(200)
  if (dbError) return NextResponse.json({ success: false, error: 'Nie udało się wczytać dziennika' }, { status: 500 })

  const entries = (data ?? []).map(e => ({
    id: e.id,
    at: e.created_at,
    who: e.actor_name || 'Obsługa MiSK',
    what: supportAccessLabel(e.details as Record<string, string> | null),
  }))
  return NextResponse.json({ success: true, entries }, { headers: { 'Cache-Control': 'private, no-store' } })
}
