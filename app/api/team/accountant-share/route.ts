import { unverifiedBlock } from '@/lib/company-verify/server'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  appUrl,
  exactILike,
  getTeamAccess,
  INVITE_TAKEN,
  INVITE_TTL_DAYS,
  isInviteTaken,
  newInviteToken,
  trySendEmail,
} from '@/lib/team-server'
import { effectivePermissions, isChiefMember } from '@/lib/team'
import { accountantRowOf, missingShareColumns, notifyOwnersAboutShare } from '@/lib/accountant-share'
import { SHARE_TEXTS as T } from '@/lib/accountant-share-texts'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Udostępniać może księgowa zaproszona przez właściciela albo Główna księgowa (uprawnienie chief_accountant). */
const isLead = (row: { shared_by: string | null; permissions: string[] | null }) =>
  !row.shared_by || isChiefMember('accountant', effectivePermissions('accountant', row.permissions))
const bad = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status })

/**
 * GET /api/team/accountant-share?companyId=… → panel „Udostępnij innej księgowej” dla księgowej firmy:
 * czy może udostępniać (główna księgowa) i komu już udostępniła.
 */
export async function GET(request: NextRequest) {
  const { access, error } = await getTeamAccess(request.nextUrl.searchParams.get('companyId'))
  if (error) return error
  const row = await accountantRowOf(access.company.id, access.user.id)
  if (!row)
    return NextResponse.json({ success: true, isAccountant: false, canShare: false, shared: [], invitations: [] })

  const supabase = createServiceRoleClient()
  let sharedByName: string | null = null
  if (row.shared_by) {
    const { data: u } = await supabase.from('users').select('name').eq('id', row.shared_by).maybeSingle()
    sharedByName = (u?.name as string | undefined) ?? null
  }

  const { data: members, error: mErr } = await supabase
    .from('company_users')
    .select('id, share_status, created_at, users:user_id (name, email)')
    .eq('company_id', access.company.id)
    .eq('shared_by', access.user.id)
    .order('created_at', { ascending: true })
  const { data: invs, error: iErr } = await supabase
    .from('company_invitations')
    .select('id, email, token, created_at, expires_at')
    .eq('company_id', access.company.id)
    .eq('shared_by', access.user.id)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
  const ready = !missingShareColumns(mErr) && !missingShareColumns(iErr)

  type M = {
    id: string
    share_status: string | null
    created_at: string
    users: { name: string; email: string } | null
  }
  return NextResponse.json({
    success: true,
    isAccountant: true,
    canShare: (!row.shared_by || isLead(row)) && ready,
    sharedByName,
    shared: ((members ?? []) as unknown as M[]).map(m => ({
      id: m.id,
      name: m.users?.name ?? '',
      email: m.users?.email ?? '',
      status: m.share_status === 'confirmed' ? 'confirmed' : 'pending',
      created_at: m.created_at,
    })),
    invitations: (invs ?? []).map(i => ({
      id: i.id as string,
      email: i.email as string,
      created_at: i.created_at as string,
      expired: !!i.expires_at && new Date(i.expires_at as string) < new Date(),
      link: i.token ? `${appUrl()}/join/${i.token}` : null,
    })),
  })
}

/** POST /api/team/accountant-share { companyId, email } → główna księgowa zaprasza inną księgową; właściciel dostaje informację. */
export async function POST(request: NextRequest) {
  let body: { companyId?: string; email?: string }
  try {
    body = await request.json()
  } catch {
    return bad('Nieprawidłowe żądanie')
  }
  const { access, error } = await getTeamAccess(body.companyId)
  if (error) return error
  const row = await accountantRowOf(access.company.id, access.user.id)
  if (!row) return bad(T.notAccountant, 403)
  if (row.shared_by && !isLead(row)) return bad(T.notLead, 403)
  // z niepotwierdzonej firmy nie udostępnia się dostępu innym osobom
  const blocked = await unverifiedBlock(access.company.id, 'invite', { isSuperAdmin: access.isSuperAdmin })
  if (blocked) return bad(blocked, 403)

  const email = (body.email ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(email)) return bad(T.badEmail)
  if (email === access.user.email.trim().toLowerCase()) return bad(T.ownEmail, 409)

  const supabase = createServiceRoleClient()
  const { data: existingUser } = await supabase
    .from('users')
    .select('id')
    .ilike('email', exactILike(email))
    .maybeSingle()
  if (existingUser) {
    const { data: link } = await supabase
      .from('company_users')
      .select('id')
      .eq('company_id', access.company.id)
      .eq('user_id', existingUser.id)
      .limit(1)
    if (link && link.length > 0) return bad(T.alreadyMember, 409)
  }

  // Księgowa dostaje uprawnienia głównej księgowej, bez zarządzania zespołem
  // Poziomy modułów ustawione głównej księgowej (`module:<klucz>:<poziom>`) przechodzą na udostępnienie –
  // inaczej księgowa z udostępnienia miałaby pełny dostęp do modułu ograniczonego właścicielowi (D-M6)
  const moduleTokens = ((row.permissions ?? []) as string[]).filter(
    p => typeof p === 'string' && p.startsWith('module:'),
  )
  const permissions = [
    ...effectivePermissions('accountant', row.permissions).filter(p => p !== 'team' && p !== 'chief_accountant'),
    ...moduleTokens,
  ]

  await supabase
    .from('company_invitations')
    .update({ status: 'revoked', decided_by: access.user.id, decided_at: new Date().toISOString() })
    .eq('company_id', access.company.id)
    .eq('kind', 'invite')
    .eq('status', 'pending')
    .eq('email', email)

  const token = newInviteToken()
  const { data: inv, error: insErr } = await supabase
    .from('company_invitations')
    .insert({
      company_id: access.company.id,
      kind: 'invite',
      email,
      role: 'accountant',
      permissions,
      token,
      created_by: access.user.id,
      shared_by: access.user.id,
      expires_at: new Date(Date.now() + INVITE_TTL_DAYS * 86400000).toISOString(),
    })
    .select('id')
    .single()
  if (isInviteTaken(insErr)) return bad(INVITE_TAKEN, 409)
  if (insErr) return bad(safeErrorText(insErr.message), 500)
  await logAccessEvent({
    companyId: access.company.id,
    action: 'invited',
    actor: { id: access.user.id, name: access.user.name },
    target: { userId: existingUser?.id ?? null, email },
    role: 'accountant',
    permissions,
    details: { invitation_id: inv.id, shared_by: access.user.id },
  })

  const link = `${appUrl()}/join/${token}`
  const emailSent = await trySendEmail(
    [email],
    T.inviteSubject(access.company.name),
    T.inviteBody(access.user.name, access.company.name, email, INVITE_TTL_DAYS),
    { label: T.inviteButton, url: link },
  )
  await notifyOwnersAboutShare(
    access.company,
    T.ownerTitle(access.user.name),
    T.ownerBody(access.user.name, access.company.name, email),
    T.ownerPush(access.user.name, email),
    true,
  ).catch(e => console.error('[accountant-share] powiadomienie:', (e as Error).message))

  return NextResponse.json({ success: true, id: inv.id, link, emailSent })
}

/** DELETE /api/team/accountant-share { companyId, memberId? , invitationId? } → księgowa odbiera dostęp, który sama udostępniła. */
export async function DELETE(request: NextRequest) {
  let body: { companyId?: string; memberId?: string; invitationId?: string }
  try {
    body = await request.json()
  } catch {
    return bad('Nieprawidłowe żądanie')
  }
  const { access, error } = await getTeamAccess(body.companyId)
  if (error) return error
  const supabase = createServiceRoleClient()

  if (body.memberId) {
    const { data: m } = await supabase
      .from('company_users')
      .select('id, company_id, user_id, role, permissions, shared_by')
      .eq('id', body.memberId)
      .maybeSingle()
    if (!m || m.company_id !== access.company.id) return bad(T.notFound, 404)
    if (m.shared_by !== access.user.id) return bad(T.notYours, 403)
    const { error: delErr } = await supabase.from('company_users').delete().eq('id', m.id)
    if (delErr) return bad(safeErrorText(delErr.message), 500)
    await logAccessEvent({
      companyId: access.company.id,
      action: 'removed',
      actor: { id: access.user.id, name: access.user.name },
      target: await personOf(m.user_id as string),
      role: (m.role as string) ?? 'accountant',
      permissions: (m.permissions as string[] | null) ?? null,
      details: { member_id: m.id, shared_by: m.shared_by },
    })
    return NextResponse.json({ success: true })
  }
  if (body.invitationId) {
    const { data: i } = await supabase
      .from('company_invitations')
      .select('id, company_id, shared_by, email, role')
      .eq('id', body.invitationId)
      .maybeSingle()
    if (!i || i.company_id !== access.company.id) return bad(T.notFound, 404)
    if (i.shared_by !== access.user.id) return bad(T.notYours, 403)
    await supabase
      .from('company_invitations')
      .update({ status: 'revoked', decided_by: access.user.id, decided_at: new Date().toISOString() })
      .eq('id', i.id)
    await logAccessEvent({
      companyId: access.company.id,
      action: 'invite_revoked',
      actor: { id: access.user.id, name: access.user.name },
      target: { email: i.email as string | null },
      role: (i.role as string) ?? 'accountant',
      details: { invitation_id: i.id, shared_by: i.shared_by },
    })
    return NextResponse.json({ success: true })
  }
  return bad('Nieprawidłowe żądanie')
}
