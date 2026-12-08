import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  appUrl,
  exactILike,
  forbidden,
  getTeamAccess,
  INVITE_TTL_DAYS,
  newCompanyUserId,
  newInviteToken,
  trySendEmail,
} from '@/lib/team-server'
import { grantError } from '@/lib/team-guard'
import { cleanPermissions, isAssignableRole, roleLabel } from '@/lib/team'
import { sendPushToUser } from '@/lib/push/send'
import { sendWhatsAppText, whatsappConfigured } from '@/lib/whatsapp/send'
import { logAccessEvent } from '@/lib/access-history'

/**
 * POST /api/team/requests/[id]
 * { action: 'approve', role, permissions } – zatwierdza osobę z wybranymi uprawnieniami
 * { action: 'reject' }                       – odrzuca prośbę
 * { action: 'report' }                       – zgłasza nadużycie / próbę nieautoryzowanego dostępu:
 *                                              usuwa z listy i zapisuje w dzienniku bezpieczeństwa
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let body: { action?: string; role?: string; permissions?: unknown; note?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Nieprawidłowe żądanie' }, { status: 400 })
  }

  const supabase = createServiceRoleClient()
  const { data: req } = await supabase
    .from('company_invitations')
    .select('id, company_id, kind, email, user_id, status, requester_name, requester_phone, created_at, users:user_id (name, email, phone)')
    .eq('id', id)
    .eq('kind', 'request')
    .maybeSingle()
  if (!req) return NextResponse.json({ success: false, error: 'Nie znaleziono prośby' }, { status: 404 })

  const { access, error } = await getTeamAccess(req.company_id)
  if (error) return error
  if (!access.canManage) return forbidden()
  if (req.status !== 'pending') {
    return NextResponse.json({ success: false, error: 'Ta prośba została już rozpatrzona' }, { status: 409 })
  }
  const account = req.users as unknown as { name: string; email: string; phone: string | null } | null
  const person = {
    name: account?.name || (req.requester_name as string | null) || '',
    email: (account?.email || (req.email as string | null) || '').toLowerCase(),
    phone: account?.phone || (req.requester_phone as string | null) || null,
  }
  const now = new Date().toISOString()

  if (body.action === 'reject') {
    await supabase
      .from('company_invitations')
      .update({ status: 'rejected', decided_by: access.user.id, decided_at: now })
      .eq('id', id)
    const { emailSent, whatsappSent } = await notifyRejected(access.company, person, req.user_id as string | null)
    return NextResponse.json({ success: true, emailSent, whatsappSent })
  }

  if (body.action === 'report') {
    await supabase
      .from('company_invitations')
      .update({ status: 'rejected', decided_by: access.user.id, decided_at: now, message: 'Zgłoszone nadużycie' })
      .eq('id', id)
    await reportAbuse(access, req.company_id, person, req.user_id as string | null, typeof body.note === 'string' ? body.note : null)
    return NextResponse.json({ success: true })
  }

  if (body.action !== 'approve') {
    return NextResponse.json({ success: false, error: 'Nieznana akcja' }, { status: 400 })
  }
  // Lista ról jak w superadminie: przypisywalne + Właściciel (grantError pilnuje, kto może go nadać)
  if (!isAssignableRole(body.role) && body.role !== 'company_owner') {
    return NextResponse.json({ success: false, error: 'Wybierz rolę' }, { status: 400 })
  }
  const role = body.role
  const permissions = role === 'company_owner' ? [] : cleanPermissions(body.permissions)
  const ge = grantError(access, role, permissions)
  if (ge) return forbidden(ge)

  // Prośba z formularza rejestracji nie ma konta – szukamy konta po adresie (mogło powstać w międzyczasie)
  let userId = req.user_id as string | null
  if (!userId && person.email) {
    const { data: u } = await supabase.from('users').select('id').ilike('email', exactILike(person.email)).limit(1)
    userId = (u?.[0]?.id as string | undefined) ?? null
  }

  let loginUrl = `${appUrl()}/login`
  let firstLogin = false
  if (userId) {
    const { data: existing } = await supabase
      .from('company_users')
      .select('id')
      .eq('company_id', req.company_id)
      .eq('user_id', userId)
      .limit(1)
    if (!existing || existing.length === 0) {
      const { error: insErr } = await supabase.from('company_users').insert({
        id: newCompanyUserId(),
        company_id: req.company_id,
        user_id: userId,
        role,
        permissions,
      })
      if (insErr) return NextResponse.json({ success: false, error: insErr.message }, { status: 500 })
      await logAccessEvent({
        companyId: req.company_id,
        action: 'granted',
        actor: { id: access.user.id, name: access.user.name },
        target: { userId, name: person.name || null, email: person.email || null },
        role,
        permissions,
        details: { source: 'join_request', request_id: id },
      })
    }
  } else {
    if (!person.email) return NextResponse.json({ success: false, error: 'Prośba bez adresu e-mail' }, { status: 400 })
    // Bez konta: zatwierdzone zaproszenie z wybranymi uprawnieniami. Osoba ustawia hasło z linku
    // (e-mail jest zablokowany na ten z prośby) i od razu jest w firmie.
    await supabase
      .from('company_invitations')
      .update({ status: 'revoked', decided_by: access.user.id, decided_at: now })
      .eq('company_id', req.company_id)
      .eq('kind', 'invite')
      .eq('status', 'pending')
      .eq('email', person.email)
    const token = newInviteToken()
    const { error: invErr } = await supabase.from('company_invitations').insert({
      company_id: req.company_id,
      kind: 'invite',
      email: person.email,
      role,
      permissions,
      token,
      requester_name: person.name || null,
      requester_phone: person.phone,
      created_by: access.user.id,
      expires_at: new Date(Date.now() + INVITE_TTL_DAYS * 86400000).toISOString(),
    })
    if (invErr) return NextResponse.json({ success: false, error: invErr.message }, { status: 500 })
    await logAccessEvent({
      companyId: req.company_id,
      action: 'invited',
      actor: { id: access.user.id, name: access.user.name },
      target: { email: person.email, name: person.name || null },
      role,
      permissions,
      details: { source: 'join_request', request_id: id },
    })
    loginUrl = `${appUrl()}/join/${token}`
    firstLogin = true
  }

  await supabase
    .from('company_invitations')
    .update({ status: 'accepted', role, permissions, decided_by: access.user.id, decided_at: now })
    .eq('id', id)

  const { emailSent, whatsappSent } = await notifyAccepted(access.company, person, role, loginUrl, firstLogin, userId)
  return NextResponse.json({ success: true, emailSent, whatsappSent, needsPassword: firstLogin })
}

/** Wiadomość do osoby: „Twoje zaproszenie zostało zaakceptowane, możesz już się zalogować” – e-mail, WhatsApp i push. */
async function notifyAccepted(
  company: { id: string; name: string },
  person: { name: string; email: string; phone: string | null },
  role: string,
  url: string,
  firstLogin: boolean,
  userId: string | null,
) {
  const head = `Twoje zaproszenie zostało zaakceptowane. Możesz już się zalogować.`
  const how = firstLogin
    ? `Przy pierwszym wejściu ustaw hasło do konta ${person.email} – link poniżej.`
    : `Zaloguj się adresem ${person.email}.`
  const text = `${head}\n\nMasz dostęp do firmy ${company.name} jako: ${roleLabel(role)}.\n${how}`
  const emailSent = person.email
    ? await trySendEmail([person.email], `Zaproszenie zaakceptowane – ${company.name}`, text, {
        label: firstLogin ? 'Ustaw hasło i zaloguj się' : 'Zaloguj się',
        url,
      })
    : false

  let whatsappSent = false
  if (person.phone && whatsappConfigured()) {
    const r = await sendWhatsAppText({
      to: person.phone,
      body: `${head} Firma: ${company.name} (${roleLabel(role)}). ${firstLogin ? 'Ustaw hasło: ' : 'Logowanie: '}${url}`,
      companyId: company.id,
      companyName: company.name,
      userName: person.name || null,
    }).catch(() => ({ ok: false as const }))
    whatsappSent = r.ok
  }
  if (userId) {
    await sendPushToUser(userId, { title: 'Zaproszenie zaakceptowane', body: `Masz dostęp do ${company.name}`, url: '/login', tag: 'join-accepted' }).catch(
      () => 0,
    )
  }
  return { emailSent, whatsappSent }
}

/**
 * Wiadomość do osoby: właściciel nie przyznał dostępu. Bez nazwy firmy (osoba podała tylko NIP –
 * odmowa nie może zdradzać, czyja to firma), e-mail, WhatsApp i push.
 */
async function notifyRejected(
  company: { id: string; name: string; nip?: string | null },
  person: { name: string; email: string; phone: string | null },
  userId: string | null,
) {
  const nip = String(company.nip ?? '').replace(/\D/g, '')
  const firm = nip ? `firmy o NIP ${nip}` : 'firmy'
  const text =
    `Właściciel ${firm} nie przyznał Ci dostępu w aplikacji MiSK. Twoja prośba została odrzucona i nie masz dostępu do danych tej firmy.\n\n` +
    `Jeśli to pomyłka, skontaktuj się bezpośrednio z właścicielem firmy – może Cię zaprosić w aplikacji.`
  const emailSent = person.email ? await trySendEmail([person.email], `Prośba o dostęp odrzucona – ${firm}`, text) : false
  let whatsappSent = false
  if (person.phone && whatsappConfigured()) {
    const r = await sendWhatsAppText({
      to: person.phone,
      body: `Właściciel ${firm} nie przyznał Ci dostępu w aplikacji MiSK. Jeśli to pomyłka, skontaktuj się z nim bezpośrednio.`,
      companyId: company.id,
      companyName: company.name,
      userName: person.name || null,
    }).catch(() => ({ ok: false as const }))
    whatsappSent = r.ok
  }
  if (userId) {
    await sendPushToUser(userId, { title: 'Prośba o dostęp odrzucona', body: `Właściciel ${firm} nie przyznał dostępu`, url: '/join', tag: 'join-rejected' }).catch(
      () => 0,
    )
  }
  return { emailSent, whatsappSent }
}

/**
 * Zgłoszenie nadużycia przez właściciela: wpis w dzienniku prób NIP (z IP, urządzeniem i czasem ostatniej
 * próby tej osoby) i informacja do superadmina. Przy powtórkach z tych wpisów da się zgłosić sprawę dalej.
 */
async function reportAbuse(
  access: { user: { id: string; name: string }; company: { id: string; name: string; nip: string | null } },
  companyId: string,
  person: { name: string; email: string; phone: string | null },
  userId: string | null,
  note: string | null,
) {
  const supabase = createServiceRoleClient()
  const { data: attempts } = await supabase
    .from('company_admin_events')
    .select('created_at, details')
    .eq('company_id', companyId)
    .eq('action', 'nip_attempt')
    .order('created_at', { ascending: false })
    .limit(200)
  const mine = (attempts ?? []).filter(a => {
    const d = a.details as { email?: string | null; abuse_report?: boolean } | null
    return !d?.abuse_report && !!person.email && (d?.email ?? '').toLowerCase() === person.email
  })
  const last = (mine[0]?.details ?? {}) as { ip?: string | null; user_agent?: string | null; device?: string | null }

  const { error } = await supabase.from('company_admin_events').insert({
    company_id: companyId,
    company_name: access.company.name,
    company_nip: access.company.nip,
    action: 'nip_attempt',
    actor_id: userId,
    actor_name: person.name || null,
    details: {
      abuse_report: true,
      email: person.email || null,
      phone: person.phone,
      ip: last.ip ?? null,
      user_agent: last.user_agent ?? null,
      device: last.device ?? null,
      attempts: mine.length,
      first_attempt_at: mine[mine.length - 1]?.created_at ?? null,
      last_attempt_at: mine[0]?.created_at ?? null,
      reported_by: access.user.id,
      reported_by_name: access.user.name,
      note: note?.trim().slice(0, 500) || null,
      source: 'register',
    },
  })
  if (error) console.error('[abuse-report] dziennik:', error.message)

  const { data: admins } = await supabase.from('users').select('id, email').eq('role', 'super_admin').limit(10)
  const title = `Zgłoszone nadużycie: ${access.company.name}`
  const text =
    `${access.user.name} zgłosił(a) próbę nieautoryzowanego dostępu do firmy ${access.company.name} (NIP ${access.company.nip ?? '—'}).\n\n` +
    `Kto: ${person.name || 'nie podano'}\nE-mail: ${person.email || 'nie podano'}\nTelefon: ${person.phone || 'nie podano'}\n` +
    `IP: ${last.ip ?? 'nieznane'}\nUrządzenie: ${last.device ?? 'nieznane'}\nLiczba prób: ${mine.length}` +
    (note ? `\nUwagi właściciela: ${note}` : '') +
    `\n\nWszystkie zgłoszenia: panel superadmina → „Próby NIP”.`
  await trySendEmail(
    (admins ?? []).map(a => a.email as string).filter(Boolean),
    title,
    text,
    { label: 'Otwórz panel superadmina', url: `${appUrl()}/nimda` },
  )
  await Promise.all(
    (admins ?? []).map(a =>
      sendPushToUser(a.id as string, { title, body: `${person.name || person.email}`, url: '/nimda', tag: 'abuse-report' }).catch(() => 0),
    ),
  )
}
