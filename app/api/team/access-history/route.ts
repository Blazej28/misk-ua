import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * GET /api/team/access-history?companyId=… → historia nadawania i odbierania dostępu do firmy
 * (zaproszenia, przyjęcia, zmiany roli i uprawnień, odebrania; zaproszenie i przyjęcie łączy w jeden wpis karta). Widzi ją Właściciel i Administrator
 * (bez głównej księgowej, jak historię logowań). Ostatnie 300 wpisów.
 */
export async function GET(request: NextRequest) {
  const { access, error } = await getTeamAccess(request.nextUrl.searchParams.get('companyId'))
  if (error) return error
  if (!access.canManage || (access as { chiefOnly?: boolean }).chiefOnly)
    return forbidden('Історію доступів бачить власник або адміністратор компанії')

  const { data, error: dbError } = await createServiceRoleClient()
    .from('company_access_events')
    .select('id, created_at, action, actor_name, target_name, target_email, role, permissions, details')
    .eq('company_id', access.company.id)
    .order('created_at', { ascending: false })
    .limit(300)
  if (dbError) {
    // Tabela jeszcze nie istnieje (migracja nieuruchomiona) – pusta historia zamiast błędu
    if (/company_access_events/.test(safeErrorText(dbError.message)))
      return NextResponse.json({ success: true, entries: [] })
    return NextResponse.json({ success: false, error: 'Не вдалося завантажити історію доступів' }, { status: 500 })
  }
  // Stan zaproszeń (oczekuje / wygasło / anulowane) – historia łączy zaproszenie i przyjęcie w jeden wpis
  const invIds = [
    ...new Set(
      (data ?? [])
        .filter(e => e.action === 'invited')
        .map(e => ((e.details ?? {}) as Record<string, unknown>).invitation_id)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const invState = new Map<string, { status: string | null; expires_at: string | null }>()
  if (invIds.length) {
    const { data: invs } = await createServiceRoleClient()
      .from('company_invitations')
      .select('id, status, expires_at')
      .eq('company_id', access.company.id)
      .in('id', invIds)
    for (const i of (invs ?? []) as { id: string; status: string | null; expires_at: string | null }[])
      invState.set(i.id, i)
  }
  const entries = (data ?? []).map(e => {
    const d = (e.details ?? {}) as Record<string, unknown>
    return {
      id: e.id as string,
      at: e.created_at as string,
      action: e.action as string,
      who: (e.actor_name as string | null) || null,
      whom: (e.target_name as string | null) || (e.target_email as string | null) || null,
      email: (e.target_email as string | null) || null,
      role: (e.role as string | null) || null,
      roleBefore: (d.role_before as string | undefined) ?? null,
      permissions: (e.permissions as string[] | null) ?? null,
      permissionsBefore: (d.permissions_before as string[] | null | undefined) ?? null,
      source: (d.source as string | undefined) ?? null,
      cascade: d.cascade === true,
      invitationId: typeof d.invitation_id === 'string' ? d.invitation_id : null,
      inviteStatus: typeof d.invitation_id === 'string' ? (invState.get(d.invitation_id)?.status ?? null) : null,
      inviteExpiresAt: typeof d.invitation_id === 'string' ? (invState.get(d.invitation_id)?.expires_at ?? null) : null,
      scope: typeof d.scope === 'string' ? d.scope : null,
      count: typeof d.count === 'number' ? d.count : null,
      mailboxes: Array.isArray(d.mailboxes) ? (d.mailboxes as { email: string; from: string; to: string }[]) : null,
    }
  })
  return NextResponse.json({ success: true, entries }, { headers: { 'Cache-Control': 'private, no-store' } })
}
