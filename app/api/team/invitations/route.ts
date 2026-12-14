import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { addSelfAsAccountant, appUrl, exactILike, forbidden, getTeamAccess, INVITE_TTL_DAYS, newInviteToken, trySendEmail } from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { accessToSave, isAssignableRole, roleLabel, type Permission } from '@/lib/team'
import { logAccessEvent } from '@/lib/access-history'
import { safeErrorText } from '@/lib/security/safe-error'
import { customRoleGrant } from '@/lib/team-roles'
import { getCustomRole, setInvitationCustomRole } from '@/lib/team-roles-server'
import { RT } from '@/lib/team-roles-texts'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** POST /api/team/invitations { companyId, email, role, permissions } → zaproszenie z linkiem. */
export async function POST(request: NextRequest) {
  let body: { companyId?: string; email?: string; role?: string; permissions?: unknown; custom_role_id?: unknown }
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
  // Własna rola firmy („Role w firmie”): rola bazowa i uprawnienia z roli; przy przyjęciu bierzemy jej aktualny zestaw
  const pickedRole =
    typeof body.custom_role_id === 'string' ? await getCustomRole(access.company.id, body.custom_role_id) : null
  if (typeof body.custom_role_id === 'string') {
    if (!pickedRole) return NextResponse.json({ success: false, error: RT.errNotFound }, { status: 404 })
    const grant = customRoleGrant(pickedRole)
    body.role = grant.role
    body.permissions = grant.permissions
  }
  if (!isAssignableRole(body.role) && body.role !== 'company_owner') {
    return NextResponse.json({ success: false, error: 'Wybierz rolę' }, { status: 400 })
  }
  const role = body.role
  const permissions = role === 'company_owner' ? [] : accessToSave(role, body.permissions) as Permission[]
  const ge = grantError(access, role, permissions)
  if (ge) return forbidden(ge)

  // Zaproszenie na własny adres: rola Księgowa → od razu dokładamy ją sobie (bez e-maila),
  // inne role nie mają sensu, bo ta osoba już zarządza firmą
  if (email === access.user.email.trim().toLowerCase()) {
    if (role !== 'accountant') {
      return NextResponse.json(
        { success: false, error: 'To Twój adres – masz już dostęp do tej firmy. Żeby być też jej księgową, użyj „Zostań księgową tej firmy”.' },
        { status: 409 },
      )
    }
    const r = await addSelfAsAccountant(access)
    if (!r.success) return NextResponse.json({ success: false, error: r.error }, { status: r.status })
    return NextResponse.json({ success: true, selfAccountant: true, already: r.already })
  }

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
  if (insErr) return NextResponse.json({ success: false, error: safeErrorText(insErr?.message) }, { status: 500 })
  if (pickedRole) await setInvitationCustomRole(inv.id, pickedRole.id)
  await logAccessEvent({
    companyId: access.company.id,
    action: 'invited',
    actor: { id: access.user.id, name: access.user.name },
    target: { userId: existingUser?.id ?? null, email },
    role,
    permissions,
    details: { invitation_id: inv.id, ...((access as { chiefOnly?: boolean }).chiefOnly ? { shared_by: access.user.id } : {}) },
  })

  const link = `${appUrl()}/join/${token}`
  const emailSent = await trySendEmail(
    [email],
    `Zaproszenie do firmy ${access.company.name} w aplikacji MiSKA – Moja Interaktywna Super Księgowa`,
    `${access.user.name} zaprasza Cię do firmy ${access.company.name} jako: ${pickedRole?.name ?? roleLabel(role)}.\n\n` +
      `Kliknij przycisk, aby przyjąć zaproszenie. Jeśli nie masz jeszcze konta, załóż je na ten adres e-mail (${email}).\n\n` +
      `Jeśli masz już konto w MiSK, też kliknij przycisk – link potwierdza, że ten adres e-mail należy do Ciebie, i bez niego nie da się dołączyć do firmy.\n\n` +
      `Zaproszenie jest ważne ${INVITE_TTL_DAYS} dni.`,
    { label: 'Przyjmij zaproszenie', url: link },
  )

  return NextResponse.json({ success: true, id: inv.id, link, emailSent })
}
