import { apiError } from '@/lib/http/api-errors'
import { unverifiedBlock } from '@/lib/company-verify/server'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  addSelfAsAccountant,
  appUrl,
  exactILike,
  forbidden,
  getTeamAccess,
  INVITE_TTL_DAYS,
  newInviteToken,
  trySendEmail,
  INVITE_TAKEN,
  isInviteTaken,
} from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { accessLabel, accessToSave, isAssignableRole, type Permission } from '@/lib/team'
import { notifyOwnersAboutShare } from '@/lib/accountant-share'
import { SHARE_TEXTS } from '@/lib/accountant-share-texts'
import { logAccessEvent } from '@/lib/access-history'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { customRoleGrant } from '@/lib/team-roles'
import { getCustomRole, setInvitationCustomRole } from '@/lib/team-roles-server'
import { RT } from '@/lib/team-roles-texts'
import { mailErrorResponse } from '@/lib/mail/api'
import { MT as MAIL_TEXTS } from '@/lib/mail/texts'
import { checkMailGrants, saveInvitationMailboxes } from '@/lib/mail/team-access'
import { parseMailGrants } from '@/lib/mail/team-access-core'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** POST /api/team/invitations { companyId, email, role, permissions, mailboxes?: [{ id, level }] } → zaproszenie z linkiem. */
export async function POST(request: NextRequest) {
  let body: {
    companyId?: string
    email?: string
    role?: string
    permissions?: unknown
    custom_role_id?: unknown
    mailboxes?: unknown
  }
  try {
    body = await request.json()
  } catch {
    return apiError(400, 'invalid_request')
  }
  const { access, error } = await getTeamAccess(body.companyId)
  if (error) return error
  if (!access.canManage) return forbidden()
  // niepotwierdzona firma nie zaprasza osób
  const blocked = await unverifiedBlock(access.company.id, 'invite', { isSuperAdmin: access.isSuperAdmin })
  if (blocked) return forbidden(blocked)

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
  const permissions = role === 'company_owner' ? [] : (accessToSave(role, body.permissions) as Permission[])
  const ge = grantError(access, role, permissions)
  if (ge) return forbidden(ge)

  // Zaproszenie na własny adres: rola Księgowa → od razu dokładamy ją sobie (bez e-maila),
  // inne role nie mają sensu, bo ta osoba już zarządza firmą
  if (email === access.user.email.trim().toLowerCase()) {
    if (role !== 'accountant') {
      return NextResponse.json(
        {
          success: false,
          error:
            'To Twój adres – masz już dostęp do tej firmy. Żeby być też jej księgową, użyj „Zostań księgową tej firmy”.',
        },
        { status: 409 },
      )
    }
    const r = await addSelfAsAccountant(access)
    if (!r.success) return NextResponse.json({ success: false, error: r.error }, { status: r.status })
    return NextResponse.json({ success: true, selfAccountant: true, already: r.already })
  }

  const supabase = createServiceRoleClient()

  // Czy ta osoba już jest w firmie?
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
    if (link && link.length > 0) {
      return NextResponse.json({ success: false, error: 'Ta osoba ma już dostęp do firmy' }, { status: 409 })
    }
  }

  // Skrzynki e-mail do udostępnienia (tylko własne): sprawdzamy przed wysłaniem zaproszenia
  const mailGrants = parseMailGrants(body.mailboxes).filter(g => g.level !== 'none')
  let mailboxes: Awaited<ReturnType<typeof checkMailGrants>> = []
  if (mailGrants.length) {
    if (access.user.previewBy) return forbidden(MAIL_TEXTS.errPreview)
    try {
      mailboxes = await checkMailGrants(access.user.id, access.company.id, mailGrants)
    } catch (e) {
      return mailErrorResponse(e)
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
      // Główna księgowa (bez roli Właściciel/Administrator) zaprasza księgową = udostępnienie: właściciel dostaje informację
      ...(access.chiefOnly ? { shared_by: access.user.id } : {}),
      expires_at: expires.toISOString(),
    })
    .select('id')
    .single()
  if (isInviteTaken(insErr)) return NextResponse.json({ success: false, error: INVITE_TAKEN }, { status: 409 })
  if (insErr)
    return NextResponse.json(
      { success: false, error: safeErrorText(insErr?.message) },
      { status: safeErrorStatus(insErr?.message) },
    )
  if (pickedRole) await setInvitationCustomRole(inv.id, pickedRole.id)
  if (mailboxes.length) {
    try {
      await saveInvitationMailboxes(inv.id, mailGrants)
    } catch (e) {
      // Bez wybranych skrzynek zaproszenie nie wychodzi: osoba zapraszająca spróbuje jeszcze raz
      await supabase.from('company_invitations').delete().eq('id', inv.id)
      return mailErrorResponse(e)
    }
  }
  await logAccessEvent({
    companyId: access.company.id,
    action: 'invited',
    actor: { id: access.user.id, name: access.user.name },
    target: { userId: existingUser?.id ?? null, email },
    role,
    permissions,
    details: {
      invitation_id: inv.id,
      ...(access.chiefOnly ? { shared_by: access.user.id } : {}),
      ...(mailboxes.length ? { mailboxes: mailboxes.map(m => ({ email: m.email, from: 'none', to: m.level })) } : {}),
    },
  })

  const link = `${appUrl()}/join/${token}`
  const emailSent = await trySendEmail(
    [email],
    `${existingUser ? 'Masz dostęp do firmy' : 'Zaproszenie do firmy'} ${access.company.name} w aplikacji MiSK – Moja Interaktywna Super Księgowa`,
    `${access.user.name} zaprasza Cię do firmy ${access.company.name} jako: ${pickedRole?.name ?? accessLabel(role, permissions)}.\n\n` +
      (existingUser
        ? `Kliknij przycisk, a firma od razu pojawi się na Twojej liście firm. Link potwierdza, że ten adres e-mail należy do Ciebie – bez niego nie da się dołączyć do firmy.\n\n`
        : `Kliknij przycisk, aby przyjąć zaproszenie. Jeśli nie masz jeszcze konta, załóż je na ten adres e-mail (${email}).\n\n`) +
      `Zaproszenie jest ważne ${INVITE_TTL_DAYS} dni.`,
    { label: 'Przyjmij zaproszenie', url: link },
  )

  if (access.chiefOnly) {
    await notifyOwnersAboutShare(
      access.company,
      SHARE_TEXTS.ownerTitle(access.user.name),
      SHARE_TEXTS.ownerBody(access.user.name, access.company.name, email),
      SHARE_TEXTS.ownerPush(access.user.name, email),
      true,
    ).catch(e => console.error('[team] powiadomienie o udostępnieniu:', (e as Error).message))
  }
  return NextResponse.json({ success: true, id: inv.id, link, emailSent })
}
