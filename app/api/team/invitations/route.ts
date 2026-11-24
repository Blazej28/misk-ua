import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, exactILike, forbidden, getTeamAccess, INVITE_TTL_DAYS, newInviteToken, trySendEmail } from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { cleanPermissions, isAssignableRole, roleLabel } from '@/lib/team'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** POST /api/team/invitations { companyId, email, role, permissions } → zaproszenie z linkiem. */
export async function POST(request: NextRequest) {
  let body: { companyId?: string; email?: string; role?: string; permissions?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Nieprawidłowe żądanie' }, { status: 400 })
  }
  const { access, error } = await getTeamAccess(body.companyId)
  if (error) return error
  if (!access.canManage) return forbidden()

  const email = (body.email ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ success: false, error: 'Podaj poprawny adres e-mail' }, { status: 400 })
  }
  // Lista ról jak w superadminie: przypisywalne + Właściciel (grantError pilnuje, kto może go nadać)
  if (!isAssignableRole(body.role) && body.role !== 'company_owner') {
    return NextResponse.json({ success: false, error: 'Wybierz rolę' }, { status: 400 })
  }
  const role = body.role
  const permissions = role === 'company_owner' ? [] : cleanPermissions(body.permissions)
  const ge = grantError(access, role, permissions)
  if (ge) return forbidden(ge)

  const supabase = createServiceRoleClient()

  // Czy ta osoba już jest w firmie?
  const { data: existingUser } = await supabase.from('users').select('id').ilike('email', exactILike(email)).maybeSingle()
  if (existingUser) {
    const { data: link } = await supabase
      .from('company_users')
      .select('id')
      .eq('company_id', access.company.id)
      .eq('user_id', existingUser.id)
      .limit(1)
    if (link && link.length > 0) {
      return NextResponse.json({ success: false, error: 'Ta osoba ma już dostęp do firmy' }, { status: 409 })
    }
  }

  // Poprzednie oczekujące zaproszenie na ten adres zastępujemy nowym
  await supabase
    .from('company_invitations')
    .update({ status: 'revoked', decided_by: access.user.id, decided_at: new Date().toISOString() })
    .eq('company_id', access.company.id)
    .eq('kind', 'invite')
    .eq('status', 'pending')
    .eq('email', email)

  const token = newInviteToken()
  const expires = new Date(Date.now() + INVITE_TTL_DAYS * 86400000)
  const { data: inv, error: insErr } = await supabase
    .from('company_invitations')
    .insert({
      company_id: access.company.id,
      kind: 'invite',
      email,
      role,
      permissions,
      token,
      created_by: access.user.id,
      expires_at: expires.toISOString(),
    })
    .select('id')
    .single()
  if (insErr) return NextResponse.json({ success: false, error: insErr.message }, { status: 500 })

  const link = `${appUrl()}/join/${token}`
  const emailSent = await trySendEmail(
    [email],
    `Zaproszenie do firmy ${access.company.name} w aplikacji MiSKA – Moja Interaktywna Super Księgowa`,
    `${access.user.name} zaprasza Cię do firmy ${access.company.name} jako: ${roleLabel(role)}.\n\n` +
      `Kliknij przycisk, aby przyjąć zaproszenie. Jeśli nie masz jeszcze konta, załóż je na ten adres e-mail (${email}).\n\n` +
      `Zaproszenie jest ważne ${INVITE_TTL_DAYS} dni.`,
    { label: 'Przyjmij zaproszenie', url: link },
  )

  return NextResponse.json({ success: true, id: inv.id, link, emailSent })
}
