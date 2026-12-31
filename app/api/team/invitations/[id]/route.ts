import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { logAccessEvent } from '@/lib/access-history'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/** DELETE /api/team/invitations/[id] → anuluje zaproszenie. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('company_invitations')
    .select('id, company_id, status, role, email, permissions')
    .eq('id', id)
    .maybeSingle()
  if (!inv) return apiError(404, 'invitation_not_found')

  const { access, error } = await getTeamAccess(inv.company_id)
  if (error) return error
  if (!access.canManage) return forbidden()
  if (access.chiefOnly && inv.role !== 'accountant')
    return forbidden('Główna księgowa zarządza tylko dostępem księgowych')
  if (inv.status !== 'pending') return NextResponse.json({ success: true })

  const { error: upErr } = await supabase
    .from('company_invitations')
    .update({ status: 'revoked', decided_by: access.user.id, decided_at: new Date().toISOString() })
    .eq('id', id)
  if (upErr)
    return NextResponse.json(
      { success: false, error: safeErrorText(upErr?.message) },
      { status: safeErrorStatus(upErr?.message) },
    )
  await logAccessEvent({
    companyId: inv.company_id,
    action: 'invite_revoked',
    actor: { id: access.user.id, name: access.user.name },
    target: { email: inv.email },
    role: inv.role,
    permissions: inv.permissions,
    details: { invitation_id: inv.id },
  })
  return NextResponse.json({ success: true })
}
