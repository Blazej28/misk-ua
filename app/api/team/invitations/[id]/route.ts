import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'

/** DELETE /api/team/invitations/[id] → anuluje zaproszenie. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('company_invitations')
    .select('id, company_id, status')
    .eq('id', id)
    .maybeSingle()
  if (!inv) return NextResponse.json({ success: false, error: 'Nie znaleziono zaproszenia' }, { status: 404 })

  const { access, error } = await getTeamAccess(inv.company_id)
  if (error) return error
  if (!access.canManage) return forbidden()
  if (inv.status !== 'pending') return NextResponse.json({ success: true })

  const { error: upErr } = await supabase
    .from('company_invitations')
    .update({ status: 'revoked', decided_by: access.user.id, decided_at: new Date().toISOString() })
    .eq('id', id)
  if (upErr) return NextResponse.json({ success: false, error: upErr.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
