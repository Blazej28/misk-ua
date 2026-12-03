import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, getTeamAccess } from '@/lib/team-server'
import { effectivePermissions } from '@/lib/team'

export const dynamic = 'force-dynamic'

/** GET /api/team?companyId=… → członkowie, zaproszenia i prośby o dołączenie. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const { access, error } = await getTeamAccess(companyId)
  if (error) return error
  // Lista osób i ról firmy tylko dla Właściciela i Administratora
  if (!access.canManage) {
    return NextResponse.json({ success: false, error: 'Dostępy firmy są dostępne tylko dla właściciela i administratora' }, { status: 403 })
  }

  const supabase = createServiceRoleClient()
  const { data: rows, error: e1 } = await supabase
    .from('company_users')
    .select('id, user_id, role, permissions, created_at, users:user_id (id, name, email, phone, last_login_at)')
    .eq('company_id', access.company.id)
    .order('created_at', { ascending: true })
  if (e1) return NextResponse.json({ success: false, error: e1.message }, { status: 500 })

  type Row = {
    id: string
    user_id: string
    role: string
    permissions: string[] | null
    created_at: string
    users: { id: string; name: string; email: string; phone: string | null; last_login_at: string | null } | null
  }
  const members = ((rows ?? []) as unknown as Row[]).map(r => ({
    id: r.id,
    user_id: r.user_id,
    name: r.users?.name ?? 'Nieznany użytkownik',
    email: r.users?.email ?? '',
    phone: r.users?.phone ?? null,
    last_login_at: r.users?.last_login_at ?? null,
    role: r.role,
    permissions: effectivePermissions(r.role, r.permissions),
    created_at: r.created_at,
    is_me: r.user_id === access.user.id,
  }))

  let invitations: unknown[] = []
  let requests: unknown[] = []
  if (access.canManage) {
    const { data: inv } = await supabase
      .from('company_invitations')
      .select('id, kind, email, user_id, role, permissions, message, status, token, created_at, expires_at, requester_name, requester_phone, requester_position, users:user_id (name, email, phone)')
      .eq('company_id', access.company.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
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
      users: { name: string; email: string; phone: string | null } | null
    }
    const list = (inv ?? []) as unknown as InvRow[]
    invitations = list
      .filter(i => i.kind === 'invite')
      .map(i => ({
        id: i.id,
        email: i.email,
        role: i.role,
        permissions: i.permissions,
        created_at: i.created_at,
        expires_at: i.expires_at,
        expired: !!i.expires_at && new Date(i.expires_at) < new Date(),
        link: i.token ? `${appUrl()}/join/${i.token}` : null,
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

  return NextResponse.json({
    success: true,
    company: access.company,
    canManage: access.canManage,
    isSuperAdmin: access.isSuperAdmin,
    myRole: access.membership?.role ?? null,
    // Właściciel / Administrator, który jest też księgową tej firmy („Zostań księgową tej firmy”)
    meAccountant: members.some(m => m.is_me && m.role === 'accountant'),
    members,
    invitations,
    requests,
  })
}
