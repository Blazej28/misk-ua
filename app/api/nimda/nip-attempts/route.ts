import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET → ostatnie próby użycia NIP-u firmy, która już jest w systemie (dziennik bezpieczeństwa). */
export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const { data, error } = await createServiceRoleClient()
    .from('company_admin_events')
    .select('id, company_id, company_name, company_nip, actor_id, actor_name, details, created_at')
    .eq('action', 'nip_attempt')
    .order('created_at', { ascending: false })
    .limit(300)
  if (error)
    return NextResponse.json(
      { success: false, error: safeErrorText(error?.message) },
      { status: safeErrorStatus(error?.message) },
    )
  return NextResponse.json({ success: true, attempts: data ?? [] })
}
