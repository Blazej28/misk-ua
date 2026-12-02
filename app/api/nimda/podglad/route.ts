import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser, strongestMembership, jsonError } from '@/lib/auth/company-access'
import { logCompanyEvent } from '@/lib/company-lifecycle'
import { PREVIEW_COOKIE, PREVIEW_MAX_AGE_S, encodePreview } from '@/lib/auth/preview-as'
import { readPreviewTarget } from '@/lib/auth/preview-as-server'
import { canView, effectivePermissions, isOwnOnlyRole, roleLabel, type ViewArea } from '@/lib/team'

export const dynamic = 'force-dynamic'

/**
 * Podgląd superadmina „jako użytkownik X”.
 * GET ?companyId=…            → osoby z firmy z rolą, uprawnieniami i obszarami, które widzą + bieżący podgląd
 * POST { companyId, userId }  → włącza podgląd (ciasteczko HttpOnly, wpis w dzienniku firmy)
 * DELETE                      → kończy podgląd
 * Tylko superadmin (rola sprawdzana w bazie). Podgląd jest tylko do odczytu (proxy.ts).
 */

const AREAS: ViewArea[] = ['accounting', 'invoices', 'documents', 'finance', 'fleet', 'bank', 'reports', 'hr', 'site_workers', 'team']

type MemberRow = {
  user_id: string
  role: string
  permissions: string[] | null
  created_at: string | null
  users: { id: string; name: string | null; email: string | null; last_login_at?: string | null } | null
}

async function loadMembers(companyId: string) {
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id, role, permissions, created_at, users:user_id (id, name, email, last_login_at)')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  // Ta sama osoba może mieć dwie role (np. Właściciel i Księgowa): liczy się najmocniejsza, jak w requireCompanyAccess
  const byUser = new Map<string, MemberRow[]>()
  for (const r of (data ?? []) as unknown as MemberRow[]) {
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r])
  }
  return [...byUser.values()].map(rows => {
    const m = strongestMembership(rows)!
    const permissions = effectivePermissions(m.role, m.permissions)
    const view = Object.fromEntries(AREAS.map(a => [a, canView(m.role, permissions, a)])) as Record<ViewArea, boolean>
    return {
      userId: m.user_id,
      name: m.users?.name || m.users?.email || 'Bez nazwy',
      email: m.users?.email ?? null,
      lastLoginAt: m.users?.last_login_at ?? null,
      role: m.role,
      roleLabel: roleLabel(m.role),
      otherRoles: rows.filter(r => r !== m).map(r => roleLabel(r.role)),
      permissions,
      ownOnly: isOwnOnlyRole(m.role),
      view,
    }
  })
}

export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const companyId = request.nextUrl.searchParams.get('companyId')
  if (!companyId) return jsonError(400, 'Brak firmy')
  try {
    const [members, preview] = await Promise.all([loadMembers(companyId), readPreviewTarget()])
    return NextResponse.json(
      { success: true, members, preview },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return jsonError(500, e instanceof Error ? e.message : 'Błąd')
  }
}

export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.companyId === 'string' ? body.companyId : ''
  const userId = typeof body?.userId === 'string' ? body.userId : ''
  if (!companyId || !userId) return jsonError(400, 'Wybierz firmę i osobę')

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('id, name, nip, deleted_at').eq('id', companyId).maybeSingle()
  if (!company || company.deleted_at) return jsonError(404, 'Firma nie znaleziona')
  const members = await loadMembers(companyId).catch(() => [])
  const member = members.find(m => m.userId === userId)
  if (!member) return jsonError(404, 'Ta osoba nie należy do firmy')

  await logCompanyEvent({
    company,
    action: 'superadmin_access',
    actor: { id: g.user.id, name: g.user.name },
    details: { source: 'preview_as', previewed_user_id: member.userId, previewed_user_name: member.name, previewed_role: member.role },
  })

  const res = NextResponse.json({ success: true, member })
  res.cookies.set(PREVIEW_COOKIE, encodePreview({ companyId, userId }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: PREVIEW_MAX_AGE_S,
  })
  return res
}

export async function DELETE() {
  // Zakończyć podgląd może każdy zalogowany (np. gdy rola superadmina została odebrana w trakcie)
  const res = NextResponse.json({ success: true })
  res.cookies.set(PREVIEW_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}
