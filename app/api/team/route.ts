import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, getTeamAccess } from '@/lib/team-server'
import { agencyKeys, agencyRole, effectivePermissions, moduleLevels } from '@/lib/team'
import { getCompanyModules } from '@/lib/modules/server'
import { missingShareColumns } from '@/lib/accountant-share'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { invitationMailboxes } from '@/lib/mail/team-access'
import { companyIndustry, listCustomRoles, memberCustomRoles } from '@/lib/team-roles-server'

export const dynamic = 'force-dynamic'

/** GET /api/team?companyId=… → członkowie, zaproszenia i prośby o dołączenie. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const { access, error } = await getTeamAccess(companyId)
  if (error) return error
  // Lista osób i ról firmy tylko dla Właściciela i Administratora
  if (!access.canManage) {
    return NextResponse.json(
      { success: false, error: 'Dostępy firmy są dostępne tylko dla właściciela i administratora' },
      { status: 403 },
    )
  }

  const supabase = createServiceRoleClient()
  const MEMBER_COLS =
    'id, user_id, role, permissions, created_at, users:user_id (id, name, email, phone, last_login_at)'
  let { data: rows, error: e1 }: { data: unknown[] | null; error: { message: string; code?: string } | null } =
    await supabase
      .from('company_users')
      .select(`${MEMBER_COLS}, shared_by, share_status`)
      .eq('company_id', access.company.id)
      .order('created_at', { ascending: true })
  // Przed migracją 183 (udostępnianie przez księgową) nie ma kolumn shared_by/share_status
  if (missingShareColumns(e1)) {
    ;({ data: rows, error: e1 } = await supabase
      .from('company_users')
      .select(MEMBER_COLS)
      .eq('company_id', access.company.id)
      .order('created_at', { ascending: true }))
  }
  if (e1)
    return NextResponse.json(
      { success: false, error: safeErrorText(e1?.message) },
      { status: safeErrorStatus(e1?.message) },
    )

  type Row = {
    id: string
    user_id: string
    role: string
    permissions: string[] | null
    created_at: string
    shared_by?: string | null
    share_status?: string | null
    users: { id: string; name: string; email: string; phone: string | null; last_login_at: string | null } | null
  }
  const typed = (rows ?? []) as unknown as Row[]
  const nameById = new Map(typed.map(r => [r.user_id, r.users?.name ?? '']))
  const members = typed.map(r => ({
    id: r.id,
    user_id: r.user_id,
    name: r.users?.name ?? 'Nieznany użytkownik',
    email: r.users?.email ?? '',
    phone: r.users?.phone ?? null,
    last_login_at: r.users?.last_login_at ?? null,
    role: r.role,
    permissions: effectivePermissions(r.role, r.permissions),
    // Poziomy modułów ustawione tej osobie (Pełny / Tylko podgląd / Brak; brak wpisu = wg roli)
    modules: moduleLevels(r.role, r.permissions),
    // Brygadzista albo rekruter w agencji pracy (zmienia się w Agencja pracy → „Zespół”)
    agency: agencyRole(r.role, r.permissions),
    agencies: agencyKeys(r.permissions),
    created_at: r.created_at,
    is_me: r.user_id === access.user.id,
    // Udostępnione przez główną księgową („Udostępnij innej księgowej”)
    shared_by_name: r.shared_by ? nameById.get(r.shared_by) || '—' : null,
    share_status: r.shared_by ? (r.share_status === 'confirmed' ? 'confirmed' : 'pending') : null,
  }))

  let invitations: unknown[] = []
  let requests: unknown[] = []
  if (access.canManage) {
    const INV_COLS =
      'id, kind, email, user_id, role, permissions, message, status, token, created_at, expires_at, requester_name, requester_phone, requester_position, users:user_id (name, email, phone)'
    let { data: inv, error: invErr }: { data: unknown[] | null; error: { message: string; code?: string } | null } =
      await supabase
        .from('company_invitations')
        .select(`${INV_COLS}, shared_by`)
        .eq('company_id', access.company.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
    if (missingShareColumns(invErr)) {
      ;({ data: inv } = await supabase
        .from('company_invitations')
        .select(INV_COLS)
        .eq('company_id', access.company.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false }))
    }
    type InvRow = {
      id: string
      kind: 'invite' | 'request'
      email: string | null
      user_id: string | null
      role: string
      permissions: string[]
      message: string | null
      token: string | null
      created_at: string
      expires_at: string | null
      requester_name: string | null
      requester_phone: string | null
      requester_position: string | null
      shared_by?: string | null
      users: { name: string; email: string; phone: string | null } | null
    }
    const list = (inv ?? []) as unknown as InvRow[]
    const invites = list.filter(i => i.kind === 'invite')
    const mailboxes = await invitationMailboxes(invites.map(i => i.id))
    invitations = invites.map(i => ({
      mailboxes: mailboxes.get(i.id) ?? [],
      id: i.id,
      email: i.email,
      role: i.role,
      permissions: i.permissions,
      created_at: i.created_at,
      expires_at: i.expires_at,
      expired: !!i.expires_at && new Date(i.expires_at) < new Date(),
      // Główna księgowa (bez roli zarządzającej) nie dostaje linków zaproszeń ról innych niż księgowa:
      // link pozwala założyć konto z tą rolą (D-M2, przegląd 15.12)
      link: i.token && (!access.chiefOnly || i.role === 'accountant') ? `${appUrl()}/join/${i.token}` : null,
      shared_by_name: i.shared_by ? nameById.get(i.shared_by) || '—' : null,
    }))
    requests = list
      .filter(i => i.kind === 'request')
      .map(i => ({
        id: i.id,
        name: i.users?.name || i.requester_name || '',
        email: i.users?.email ?? i.email,
        phone: i.users?.phone || i.requester_phone || null,
        has_account: !!i.user_id,
        message: i.message,
        position: i.requester_position ?? null,
        created_at: i.created_at,
      }))
  }

  // Własne role firmy („Role w firmie”) i która osoba ma którą
  const memberRole = await memberCustomRoles(access.company.id)
  const customRoles = (await listCustomRoles(access.company.id)).map(r => ({
    ...r,
    count: [...memberRole.values()].filter(id => id === r.id).length,
  }))

  return NextResponse.json({
    success: true,
    company: access.company,
    canManage: access.canManage,
    chiefOnly: access.chiefOnly,
    isSuperAdmin: access.isSuperAdmin,
    myRole: access.membership?.role ?? null,
    // Moduły włączone w firmie (zestawienie „Kto ma jaki dostęp” pokazuje tylko te)
    companyModules: await getCompanyModules(access.company.id),
    // Właściciel / Administrator, który jest też księgową tej firmy („Zostań księgową tej firmy”)
    meAccountant: members.some(m => m.is_me && m.role === 'accountant'),
    members: members.map(m => ({ ...m, custom_role_id: memberRole.get(m.id) ?? null })),
    customRoles,
    // Branża firmy – które gotowe szablony ról pokazać najpierw (null = nieznana)
    industry: await companyIndustry(access.company.id),
    invitations,
    requests,
  })
}
