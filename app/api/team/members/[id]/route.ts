import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { accessToSave, isAssignableRole, isTeamRole, type Permission } from '@/lib/team'
import { removeSharedByAccountant } from '@/lib/accountant-share'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { safeErrorText } from '@/lib/security/safe-error'
import { customRoleGrant } from '@/lib/team-roles'
import { getCustomRole, syncMemberCustomRole } from '@/lib/team-roles-server'
import { RT } from '@/lib/team-roles-texts'

async function loadMember(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('id, company_id, user_id, role, permissions')
    .eq('id', id)
    .maybeSingle()
  return data
}

async function ownerCount(companyId: string) {
  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('company_users')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('role', 'company_owner')
  return count ?? 0
}

/** PATCH /api/team/members/[id] { role, permissions } → zmienia rolę i uprawnienia członka. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let body: { role?: string; permissions?: unknown; custom_role_id?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Nieprawidłowe żądanie' }, { status: 400 })
  }
  const member = await loadMember(id)
  if (!member) return NextResponse.json({ success: false, error: 'Nie znaleziono osoby' }, { status: 404 })
  const { access, error } = await getTeamAccess(member.company_id)
  if (error) return error
  if (!access.canManage) return forbidden()

  // Własna rola firmy („Role w firmie”): rola bazowa i uprawnienia biorą się z roli
  const pickedRole =
    typeof body.custom_role_id === 'string' ? await getCustomRole(member.company_id, body.custom_role_id) : null
  if (typeof body.custom_role_id === 'string') {
    if (!pickedRole) return NextResponse.json({ success: false, error: RT.errNotFound }, { status: 404 })
    const grant = customRoleGrant(pickedRole)
    body.role = grant.role
    body.permissions = grant.permissions
  }

  const isOwnerActor = access.isSuperAdmin || access.membership?.role === 'company_owner'
  // Własne uprawnienia: tylko Właściciel i tylko w swoich dodatkowych rolach (np. Księgowa) – bez zmiany roli
  if (member.user_id === access.user.id && !access.isSuperAdmin) {
    if (!isOwnerActor || member.role === 'company_owner') return forbidden('Swoje uprawnienia może zmienić tylko właściciel firmy')
    if (body.role && body.role !== member.role) return forbidden('Własnej roli nie można zmienić – usuń ją albo dodaj nową')
  }
  const role = body.role ?? member.role
  if (!isTeamRole(role)) return NextResponse.json({ success: false, error: 'Nieznana rola' }, { status: 400 })

  // Właściciela może zmieniać tylko właściciel lub superadmin; tak samo nadawać rolę właściciela
  if ((member.role === 'company_owner' || role === 'company_owner') && !isOwnerActor) {
    return forbidden('Rolę właściciela może zmienić tylko właściciel')
  }
  if (!isAssignableRole(role) && role !== 'company_owner') {
    return NextResponse.json({ success: false, error: 'Nieznana rola' }, { status: 400 })
  }
  if (member.role === 'company_owner' && role !== 'company_owner' && (await ownerCount(member.company_id)) <= 1) {
    return NextResponse.json(
      { success: false, error: 'Firma musi mieć co najmniej jednego właściciela' },
      { status: 400 },
    )
  }
  const permissions = accessToSave(role, body.permissions) as Permission[]
  const ge = grantError(access, role, permissions)
  if (ge) return forbidden(ge)

  const supabase = createServiceRoleClient()
  const { error: upErr } = await supabase
    .from('company_users')
    .update({ role, permissions: role === 'company_owner' ? null : permissions })
    .eq('id', id)
  if (upErr) return NextResponse.json({ success: false, error: safeErrorText(upErr?.message) }, { status: 500 })
  const newPerms = role === 'company_owner' ? null : permissions
  await syncMemberCustomRole(id, member.company_id, body.custom_role_id, pickedRole, role, newPerms)
  const before = [...((member.permissions as string[] | null) ?? [])].sort()
  const after = [...(newPerms ?? [])].sort()
  if (member.role !== role || before.join(',') !== after.join(',')) {
    await logAccessEvent({
      companyId: member.company_id,
      action: 'changed',
      actor: { id: access.user.id, name: access.user.name },
      target: await personOf(member.user_id),
      role,
      permissions: newPerms,
      details: { member_id: id, role_before: member.role, permissions_before: member.permissions ?? null },
    })
  }
  return NextResponse.json({ success: true })
}

/** DELETE /api/team/members/[id] → odbiera osobie dostęp do firmy. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const member = await loadMember(id)
  if (!member) return NextResponse.json({ success: false, error: 'Nie znaleziono osoby' }, { status: 404 })
  const { access, error } = await getTeamAccess(member.company_id)
  if (error) return error
  if (!access.canManage) return forbidden()

  if (member.user_id === access.user.id) {
    return NextResponse.json({ success: false, error: 'Nie możesz odebrać dostępu samemu sobie' }, { status: 400 })
  }
  const isOwnerActor = access.isSuperAdmin || access.membership?.role === 'company_owner'
  if (member.role === 'company_owner') {
    if (!isOwnerActor) return forbidden('Właściciela może usunąć tylko właściciel')
    if ((await ownerCount(member.company_id)) <= 1) {
      return NextResponse.json(
        { success: false, error: 'Firma musi mieć co najmniej jednego właściciela' },
        { status: 400 },
      )
    }
  }
  if (member.role === 'company_admin' && !isOwnerActor && access.membership?.role !== 'company_admin') {
    return forbidden('Administratora może usunąć tylko właściciel lub administrator')
  }

  const supabase = createServiceRoleClient()
  const { error: delErr } = await supabase.from('company_users').delete().eq('id', id)
  if (delErr) return NextResponse.json({ success: false, error: safeErrorText(delErr?.message) }, { status: 500 })
  await logAccessEvent({
    companyId: member.company_id,
    action: 'removed',
    actor: { id: access.user.id, name: access.user.name },
    target: await personOf(member.user_id),
    role: member.role,
    permissions: member.permissions ?? null,
    details: { member_id: id },
  })
  // Główna księgowa traci dostęp → tracą go też księgowe, którym go udostępniła
  if (member.role === 'accountant') await removeSharedByAccountant(member.company_id, member.user_id, access.user.id)
  return NextResponse.json({ success: true })
}
