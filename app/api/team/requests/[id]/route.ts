import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, forbidden, getTeamAccess, newCompanyUserId, trySendEmail } from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { cleanPermissions, isAssignableRole, roleLabel } from '@/lib/team'

/**
 * POST /api/team/requests/[id]
 * { action: 'approve', role, permissions } – dodaje osobę do firmy z wybranymi uprawnieniami
 * { action: 'reject' }                       – odrzuca prośbę
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let body: { action?: string; role?: string; permissions?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Nieprawidłowe żądanie' }, { status: 400 })
  }

  const supabase = createServiceRoleClient()
  const { data: req } = await supabase
    .from('company_invitations')
    .select('id, company_id, kind, user_id, status, users:user_id (name, email)')
    .eq('id', id)
    .eq('kind', 'request')
    .maybeSingle()
  if (!req) return NextResponse.json({ success: false, error: 'Nie znaleziono prośby' }, { status: 404 })

  const { access, error } = await getTeamAccess(req.company_id)
  if (error) return error
  if (!access.canManage) return forbidden()
  if (req.status !== 'pending') {
    return NextResponse.json({ success: false, error: 'Ta prośba została już rozpatrzona' }, { status: 409 })
  }
  const requester = req.users as unknown as { name: string; email: string } | null
  const now = new Date().toISOString()

  if (body.action === 'reject') {
    await supabase
      .from('company_invitations')
      .update({ status: 'rejected', decided_by: access.user.id, decided_at: now })
      .eq('id', id)
    return NextResponse.json({ success: true })
  }

  if (body.action !== 'approve') {
    return NextResponse.json({ success: false, error: 'Nieznana akcja' }, { status: 400 })
  }
  // Lista ról jak w superadminie: przypisywalne + Właściciel (grantError pilnuje, kto może go nadać)
  if (!isAssignableRole(body.role) && body.role !== 'company_owner') {
    return NextResponse.json({ success: false, error: 'Wybierz rolę' }, { status: 400 })
  }
  const role = body.role
  const permissions = role === 'company_owner' ? [] : cleanPermissions(body.permissions)
  const ge = grantError(access, role, permissions)
  if (ge) return forbidden(ge)
  if (!req.user_id) return NextResponse.json({ success: false, error: 'Prośba bez konta' }, { status: 400 })

  const { data: existing } = await supabase
    .from('company_users')
    .select('id')
    .eq('company_id', req.company_id)
    .eq('user_id', req.user_id)
    .limit(1)
  if (!existing || existing.length === 0) {
    const { error: insErr } = await supabase.from('company_users').insert({
      id: newCompanyUserId(),
      company_id: req.company_id,
      user_id: req.user_id,
      role,
      permissions,
    })
    if (insErr) return NextResponse.json({ success: false, error: insErr.message }, { status: 500 })
  }

  await supabase
    .from('company_invitations')
    .update({ status: 'accepted', role, permissions, decided_by: access.user.id, decided_at: now })
    .eq('id', id)

  if (requester?.email) {
    await trySendEmail(
      [requester.email],
      `Masz dostęp do firmy ${access.company.name}`,
      `${access.user.name} zaakceptował(a) Twoją prośbę. Masz dostęp do firmy ${access.company.name} jako: ${roleLabel(role)}.`,
      { label: 'Otwórz Twoją Super Księgową', url: `${appUrl()}/login` },
    )
  }
  return NextResponse.json({ success: true })
}
