import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logCompanyEvent, requireSuperAdmin } from '@/lib/company-lifecycle'
import { SUPPORT_ACCESS_REASONS, type SupportAccessReason } from '@/lib/support-access'

/**
 * Dziennik wejść superadmina w firmę, której nie jest członkiem.
 * POST { companyId, reason, note? } → wpis 'superadmin_access' w company_admin_events.
 * Nic nie zmienia w dostępie: służy tylko do śladu, kto, kiedy i po co przeglądał cudzy podmiot
 * (regulamin § 10a). Firma widzi te wpisy w Dostępach firmy (GET /api/team/support-access).
 */
export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error

  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.companyId === 'string' ? body.companyId : ''
  if (!companyId) return NextResponse.json({ success: false, error: 'Brak firmy' }, { status: 400 })
  const reason: SupportAccessReason = body?.reason in SUPPORT_ACCESS_REASONS ? body.reason : 'unspecified'
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 300) : ''

  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: membership }] = await Promise.all([
    supabase.from('companies').select('id, name, nip').eq('id', companyId).maybeSingle(),
    supabase.from('company_users').select('id').eq('company_id', companyId).eq('user_id', guard.user.id).limit(1),
  ])
  if (!company) return NextResponse.json({ success: false, error: 'Firma nie znaleziona' }, { status: 404 })

  // Własne firmy superadmina nie są „wejściem w cudzą firmę”.
  if (membership && membership.length > 0) return NextResponse.json({ success: true, logged: false })

  await logCompanyEvent({
    company,
    action: 'superadmin_access',
    actor: { id: guard.user.id, name: guard.user.name },
    details: { source: 'company_switcher', reason, ...(note ? { note } : {}) },
  })
  return NextResponse.json({ success: true, logged: true })
}
