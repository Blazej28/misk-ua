import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { addSelfAsAccountant, forbidden, getTeamAccess } from '@/lib/team-server'
import { isTeamAdminRole } from '@/lib/team'
import { logAccessEvent } from '@/lib/access-history'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/**
 * POST /api/team/self-accountant { companyId } → „Zostań księgową tej firmy”.
 * Właściciel / Administrator dostaje dodatkowo rolę Księgowa w tej firmie (ta sama osoba, to samo konto),
 * więc może przełączać się między Trybem użytkownika a Trybem księgowej.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string }
  const { access, error } = await getTeamAccess(body.companyId)
  if (error) return error
  if (!access.canManage) return forbidden()
  const r = await addSelfAsAccountant(access)
  if (!r.success) return NextResponse.json({ success: false, error: r.error }, { status: r.status })
  return NextResponse.json({ success: true, already: r.already })
}

/**
 * DELETE /api/team/self-accountant { companyId } → „Przestań być księgową”.
 * Zdejmuje tylko dodatkową rolę Księgowa; rola Właściciela / Administratora zostaje.
 */
export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string }
  const { access, error } = await getTeamAccess(body.companyId)
  if (error) return error
  if (!access.canManage || (!access.isSuperAdmin && (!access.membership || !isTeamAdminRole(access.membership.role))))
    return forbidden()
  const { error: delErr } = await createServiceRoleClient()
    .from('company_users')
    .delete()
    .eq('company_id', access.company.id)
    .eq('user_id', access.user.id)
    .eq('role', 'accountant')
  if (delErr)
    return NextResponse.json(
      { success: false, error: safeErrorText(delErr?.message) },
      { status: safeErrorStatus(delErr?.message) },
    )
  await logAccessEvent({
    companyId: access.company.id,
    action: 'removed',
    actor: { id: access.user.id, name: access.user.name },
    target: { userId: access.user.id, name: access.user.name, email: access.user.email },
    role: 'accountant',
    details: { source: 'self_accountant' },
  })
  return NextResponse.json({ success: true })
}
