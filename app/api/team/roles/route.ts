import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess, type TeamAccess } from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { roleLabel, type Permission } from '@/lib/team'
import { cleanCustomRoleInput, customRoleGrant } from '@/lib/team-roles'
import { applyCustomRoleSettled, getCustomRole, missingCustomRoles } from '@/lib/team-roles-server'
import { RT } from '@/lib/team-roles-texts'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status })

/** Własne role tworzy i zmienia tylko Właściciel / Administrator (albo superadmin) – nie główna księgowa. */
function strongActor(access: TeamAccess): boolean {
  const r = access.membership?.role
  return access.isSuperAdmin || r === 'company_owner' || r === 'company_admin'
}
const ownerActor = (access: TeamAccess) => access.isSuperAdmin || access.membership?.role === 'company_owner'

async function readBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const b = await request.json()
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Zmiana roli zmienia dostęp osób – zapis w historii dostępów każdej z nich. */
async function logApplied(
  access: TeamAccess,
  companyId: string,
  rows: { id: string; user_id: string; role: string; permissions: string[] | null }[],
  grant: { role: string; permissions: string[] },
  roleName: string,
) {
  for (const m of rows) {
    await logAccessEvent({
      companyId,
      action: 'changed',
      actor: { id: access.user.id, name: access.user.name },
      target: await personOf(m.user_id),
      role: grant.role,
      permissions: grant.permissions,
      details: { member_id: m.id, custom_role: roleName, role_before: m.role, permissions_before: m.permissions },
    })
  }
}

/** POST /api/team/roles { companyId, name, description, base_role, access } → nowa własna rola. */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  if (!body) return bad('Nieprawidłowe żądanie')
  const { access, error } = await getTeamAccess(body.companyId as string)
  if (error) return error
  if (!strongActor(access)) return forbidden(RT.errOnlyAdmins)
  const input = cleanCustomRoleInput(body)
  if (!input.ok) return bad(input.error === 'name' ? RT.errName : RT.errBase)
  if (input.value.base_role === 'company_admin' && !ownerActor(access)) return forbidden(RT.errOwnerOnlyAdmin)
  const ge = grantError(access, input.value.base_role, input.value.access as Permission[])
  if (ge) return forbidden(ge)

  const { data, error: e } = await createServiceRoleClient()
    .from('company_custom_roles')
    .insert({ company_id: access.company.id, ...input.value, created_by: access.user.id })
    .select('id')
    .single()
  if (e) {
    if (e.code === '23505') return bad(RT.errDuplicate, 409)
    if (missingCustomRoles(e)) return bad(RT.errNotReady, 503)
    return NextResponse.json(
      { success: false, error: safeErrorText(e.message) },
      { status: safeErrorStatus(e.message) },
    )
  }
  return NextResponse.json({ success: true, id: data.id })
}

/** PATCH /api/team/roles { companyId, id, name, description, base_role, access } → zmienia rolę i dostęp jej osób. */
export async function PATCH(request: NextRequest) {
  const body = await readBody(request)
  if (!body) return bad('Nieprawidłowe żądanie')
  const { access, error } = await getTeamAccess(body.companyId as string)
  if (error) return error
  if (!strongActor(access)) return forbidden(RT.errOnlyAdmins)
  const current = await getCustomRole(access.company.id, body.id)
  if (!current) return bad(RT.errNotFound, 404)
  const input = cleanCustomRoleInput(body)
  if (!input.ok) return bad(input.error === 'name' ? RT.errName : RT.errBase)
  if ((input.value.base_role === 'company_admin' || current.base_role === 'company_admin') && !ownerActor(access))
    return forbidden(RT.errOwnerOnlyAdmin)
  const ge = grantError(access, input.value.base_role, input.value.access as Permission[])
  if (ge) return forbidden(ge)

  const { error: e } = await createServiceRoleClient()
    .from('company_custom_roles')
    .update({ ...input.value, updated_at: new Date().toISOString() })
    .eq('id', current.id)
    .eq('company_id', access.company.id)
  if (e) {
    if (e.code === '23505') return bad(RT.errDuplicate, 409)
    return NextResponse.json(
      { success: false, error: safeErrorText(e.message) },
      { status: safeErrorStatus(e.message) },
    )
  }
  // Nadajemy wersję roli odczytaną z bazy (nie z tego żądania) – równoległa zmiana nie rozjedzie dostępu osób
  const settled = await applyCustomRoleSettled(access.company.id, current.id)
  const updated = settled.role ?? { ...current, ...input.value }
  const rows = settled.rows
  await logApplied(access, access.company.id, rows, customRoleGrant(updated), updated.name)
  return NextResponse.json({ success: true, applied: rows.length })
}

/** DELETE /api/team/roles?companyId=…&id=… → usuwa rolę; osoby zachowują dotychczasowe uprawnienia. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const { access, error } = await getTeamAccess(sp.get('companyId'))
  if (error) return error
  if (!strongActor(access)) return forbidden(RT.errOnlyAdmins)
  const current = await getCustomRole(access.company.id, sp.get('id'))
  if (!current) return bad(RT.errNotFound, 404)
  if (current.base_role === 'company_admin' && !ownerActor(access)) return forbidden(RT.errOwnerOnlyAdmin)
  const supabase = createServiceRoleClient()
  // custom_role_id ma ON DELETE SET NULL – osoby zostają z rolą bazową i uprawnieniami ustawionymi ręcznie
  const { error: e } = await supabase
    .from('company_custom_roles')
    .delete()
    .eq('id', current.id)
    .eq('company_id', access.company.id)
  if (e)
    return NextResponse.json(
      { success: false, error: safeErrorText(e.message) },
      { status: safeErrorStatus(e.message) },
    )
  return NextResponse.json({ success: true, label: roleLabel(current.base_role) })
}
