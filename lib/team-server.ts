import { maskEmail } from '@/lib/email/mask'
import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser, type SessionUser } from '@/lib/session'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { effectivePermissions, isChiefMember, isTeamAdminRole } from '@/lib/team'
import { SHARE_TEXTS } from '@/lib/accountant-share-texts'
import { logAccessEvent } from '@/lib/access-history'
import { applyInvitationMailboxes } from '@/lib/mail/team-access'
import { customRoleGrant } from '@/lib/team-roles'
import { invitationCustomRole } from '@/lib/team-roles-server'
import { safeErrorText } from '@/lib/security/safe-error'

export const INVITE_TTL_DAYS = 14

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
}

export function newInviteToken(): string {
  return crypto.randomBytes(24).toString('base64url')
}

export function newCompanyUserId(): string {
  return `cu-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
}

export interface TeamAccess {
  user: SessionUser
  company: { id: string; name: string; nip: string | null }
  membership: { id: string; role: string; permissions: string[] | null } | null
  isSuperAdmin: boolean
  canManage: boolean
  /** Główna księgowa (bez roli Właściciel/Administrator): zarządza tylko dostępem księgowych. */
  chiefOnly: boolean
}

/**
 * Sprawdza zalogowanego użytkownika i jego prawa w firmie.
 * Zarządzać zespołem może właściciel, administrator, osoba z uprawnieniem „team” i superadmin.
 */
export async function getTeamAccess(
  companyId: string | null | undefined,
): Promise<{ access: TeamAccess; error?: undefined } | { access?: undefined; error: NextResponse }> {
  const user = await getSessionUser()
  if (!user) return { error: apiError(401, 'login') }
  if (!companyId) return { error: apiError(400, 'company_missing') }

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip, deleted_at')
    .eq('id', companyId)
    .maybeSingle()
  const isSuperAdmin = user.role === 'super_admin'
  if (!company || (company.deleted_at && !isSuperAdmin)) {
    return { error: apiError(404, 'company_not_found') }
  }

  // Ta sama osoba może mieć kilka wierszy (np. właściciel i księgowa) – bierzemy najmocniejszy
  const { data: rows } = await supabase
    .from('company_users')
    .select('id, role, permissions')
    .eq('company_id', companyId)
    .eq('user_id', user.id)
  const order = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']
  const membership = (rows ?? []).sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))[0] ?? null

  if (!membership && !isSuperAdmin) {
    return { error: NextResponse.json({ success: false, error: 'Nie masz dostępu do tej firmy' }, { status: 403 }) }
  }
  // Pracownik widzi tylko swoje dokumenty, bez listy zespołu
  if (!isSuperAdmin && membership?.role === 'employee') {
    return {
      error: NextResponse.json(
        { success: false, error: 'Pracownik ma dostęp tylko do swoich dokumentów' },
        { status: 403 },
      ),
    }
  }

  // Tylko Właściciel i Administrator (albo superadmin); samo zaznaczone uprawnienie „team” nie wystarcza
  const adminManage =
    isSuperAdmin ||
    (!!membership &&
      isTeamAdminRole(membership.role) &&
      effectivePermissions(membership.role, membership.permissions).includes('team'))
  // Główna księgowa: zaprasza księgowe, zmienia ich uprawnienia, odbiera dostęp (tylko rola Księgowa)
  const chiefOnly =
    !adminManage &&
    !!membership &&
    isChiefMember(membership.role, effectivePermissions(membership.role, membership.permissions))
  const canManage = adminManage || chiefOnly

  return {
    access: {
      user,
      company: { id: company.id, name: company.name, nip: company.nip },
      membership,
      isSuperAdmin,
      canManage,
      chiefOnly,
    },
  }
}

export function forbidden(msg = 'Tylko właściciel lub administrator firmy może to zrobić') {
  return NextResponse.json({ success: false, error: msg }, { status: 403 })
}

/** Wysyła e-mail, jeśli wysyłka jest skonfigurowana. Zwraca true, gdy poszło. */
export async function trySendEmail(
  to: string[],
  subject: string,
  text: string,
  button?: { label: string; url: string },
) {
  if (!emailConfigured() || to.length === 0) return false
  const res = await sendEmail({ to, subject, text, html: notificationEmailHtml(subject, text, button) })
  if ('error' in res) {
    console.error('[team] email failed:', res.error)
    return false
  }
  return true
}

/** Adresy osób, które mogą zarządzać zespołem firmy (do powiadomień o prośbach). */
export async function teamManagerEmails(companyId: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('role, permissions, users:user_id (email)')
    .eq('company_id', companyId)
  const emails = new Set<string>()
  for (const r of (data ?? []) as unknown as {
    role: string
    permissions: string[] | null
    users: { email: string } | null
  }[]) {
    if (r.users?.email && effectivePermissions(r.role, r.permissions).includes('team')) emails.add(r.users.email)
  }
  return [...emails]
}

/**
 * Wzorzec do .ilike() dopasowujący dokładnie podany tekst (bez wieloznaczników).
 * Także `*`: PostgREST zamienia go na `%`, więc bez ucieczki „a*@x.pl” pasowałby do cudzych adresów.
 */
export function exactILike(s: string): string {
  return s.replace(/[\\%_*]/g, c => `\\${c}`)
}

export interface InvitationRow {
  id: string
  company_id: string
  kind: 'invite' | 'request'
  email: string | null
  role: string
  permissions: string[]
  status: string
  expires_at: string | null
  created_at?: string | null
}

export const INVITE_LINK_REQUIRED =
  'Щоб прийняти це запрошення, відкрийте посилання з листа із запрошенням – так ви підтвердите, що ця адреса електронної пошти належить вам.'

export const DEMO_CANNOT_JOIN =
  'Демо-акаунт не може приєднуватися до компаній. Створіть звичайний акаунт на свою електронну адресу.'

/**
 * Przyjęcie zaproszenia przez zalogowaną osobę (adres e-mail musi się zgadzać).
 *
 * Dostęp do firmy daje WYŁĄCZNIE link z e-maila (viaToken: /join/[token], rejestracja z linku) – tylko on
 * potwierdza, że osoba ma dostęp do skrzynki zaproszonego adresu (rejestracja nie wysyła maila z kodem,
 * więc adres konta sam niczego nie dowodzi). Okno „Masz dostęp do firmy” i /join wysyłają link ponownie
 * (sendInvitationLink), zamiast przyjmować zaproszenie. Konto demo nie dołącza do firm nigdy.
 */
export async function acceptInvitation(
  inv: InvitationRow,
  user: SessionUser,
  opts: { viaToken?: boolean } = {},
): Promise<{ success: true; companyId: string } | { success: false; error: string; status: number }> {
  if (inv.kind !== 'invite') return { success: false, error: 'To nie jest zaproszenie', status: 400 }
  if (inv.status !== 'pending') {
    return { success: false, error: 'To zaproszenie zostało już wykorzystane lub anulowane', status: 409 }
  }
  if (inv.expires_at && new Date(inv.expires_at) < new Date()) {
    return { success: false, error: 'Zaproszenie wygasło. Poproś o nowe.', status: 410 }
  }
  if ((inv.email ?? '').toLowerCase() !== user.email.toLowerCase()) {
    return {
      success: false,
      error: `To zaproszenie jest dla adresu ${maskEmail(inv.email ?? '')}. Zaloguj się na to konto.`,
      status: 403,
    }
  }
  if (!opts.viaToken) return { success: false, error: INVITE_LINK_REQUIRED, status: 403 }
  const supabase = createServiceRoleClient()
  const { data: acc } = await supabase.from('users').select('is_demo').eq('id', user.id).maybeSingle()
  if ((acc as { is_demo?: boolean | null } | null)?.is_demo === true)
    return { success: false, error: DEMO_CANNOT_JOIN, status: 403 }
  const { data: company } = await supabase
    .from('companies')
    .select('id, deleted_at')
    .eq('id', inv.company_id)
    .maybeSingle()
  if (!company || company.deleted_at) return { success: false, error: 'Firma już nie istnieje', status: 404 }

  const { data: existing } = await supabase
    .from('company_users')
    .select('id')
    .eq('company_id', inv.company_id)
    .eq('user_id', user.id)
    .limit(1)
  // Zaproszenie od głównej księgowej („Udostępnij innej księgowej”, migracja 196)
  const { data: shareRow } = await supabase
    .from('company_invitations')
    .select('shared_by')
    .eq('id', inv.id)
    .maybeSingle()
  const sharedBy = (shareRow as { shared_by?: string | null } | null)?.shared_by ?? null
  if (sharedBy) {
    // Główna księgowa straciła dostęp w międzyczasie → zaproszenie od niej już nie działa
    const { data: sharer } = await supabase
      .from('company_users')
      .select('id')
      .eq('company_id', inv.company_id)
      .eq('user_id', sharedBy)
      .eq('role', 'accountant')
      .limit(1)
    if (!sharer || sharer.length === 0) {
      return { success: false, error: SHARE_TEXTS.sharerGone, status: 410 }
    }
  }
  // Własna rola z zaproszenia („Role w firmie”): aktualny zestaw roli (mogła się zmienić od wysłania zaproszenia)
  const invRole = await invitationCustomRole(inv.id, inv.company_id)
  const grant = invRole ? customRoleGrant(invRole) : { role: inv.role, permissions: inv.permissions }
  if (!existing || existing.length === 0) {
    const { error } = await supabase.from('company_users').insert({
      id: newCompanyUserId(),
      company_id: inv.company_id,
      user_id: user.id,
      role: grant.role,
      permissions: grant.permissions,
      ...(invRole ? { custom_role_id: invRole.id } : {}),
      ...(sharedBy ? { shared_by: sharedBy, share_status: 'pending' } : {}),
    })
    if (error) return { success: false, error: safeErrorText(error.message), status: 500 }
    await logAccessEvent({
      companyId: inv.company_id,
      action: 'granted',
      actor: { id: user.id, name: user.name },
      target: { userId: user.id, name: user.name, email: user.email },
      role: inv.role,
      permissions: inv.permissions,
      details: {
        source: opts.viaToken ? 'invite_link' : 'invite_in_app',
        invitation_id: inv.id,
        ...(sharedBy ? { shared_by: sharedBy } : {}),
      },
    })
    if (sharedBy) {
      const { notifyOwnersAboutJoinedShare } = await import('@/lib/accountant-share')
      await notifyOwnersAboutJoinedShare(inv.company_id, sharedBy, { name: user.name, email: user.email }).catch(e =>
        console.error('[team] powiadomienie o udostępnieniu:', (e as Error).message),
      )
    }
    // Skrzynki e-mail wybrane w zaproszeniu; błąd nie blokuje dołączenia (właściciel doda je w Dostępach firmy)
    await applyInvitationMailboxes(inv.id, inv.company_id, user.id).catch(e =>
      console.error('[team] skrzynki z zaproszenia:', (e as Error).message),
    )
  }
  await supabase
    .from('company_invitations')
    .update({ status: 'accepted', user_id: user.id, decided_by: user.id, decided_at: new Date().toISOString() })
    .eq('id', inv.id)
  return { success: true, companyId: inv.company_id }
}

const linkSentAt = new Map<string, number>()

/**
 * „Akceptuj” w oknie „Masz dostęp do firmy” / na stronie /join: zamiast dodawać do firmy, wysyła ponownie
 * link z zaproszeniem na zaproszony adres. Do firmy dołącza się dopiero po kliknięciu linku (acceptInvitation
 * viaToken). Te same sprawdzenia co przy przyjęciu; ten sam link najwyżej raz na minutę.
 */
export async function sendInvitationLink(
  inv: InvitationRow,
  user: SessionUser,
): Promise<{ success: true; linkSent: boolean; email: string } | { success: false; error: string; status: number }> {
  if (inv.kind !== 'invite') return { success: false, error: 'To nie jest zaproszenie', status: 400 }
  if (inv.status !== 'pending') {
    return { success: false, error: 'To zaproszenie zostało już wykorzystane lub anulowane', status: 409 }
  }
  if (inv.expires_at && new Date(inv.expires_at) < new Date()) {
    return { success: false, error: 'Zaproszenie wygasło. Poproś o nowe.', status: 410 }
  }
  const email = (inv.email ?? '').toLowerCase()
  if (email !== user.email.toLowerCase()) {
    return {
      success: false,
      error: `To zaproszenie jest dla adresu ${maskEmail(inv.email ?? '')}. Zaloguj się na to konto.`,
      status: 403,
    }
  }
  const supabase = createServiceRoleClient()
  const { data: acc } = await supabase.from('users').select('is_demo').eq('id', user.id).maybeSingle()
  if ((acc as { is_demo?: boolean | null } | null)?.is_demo === true)
    return { success: false, error: DEMO_CANNOT_JOIN, status: 403 }
  const { data: row } = await supabase
    .from('company_invitations')
    .select('token, companies:company_id (name, deleted_at)')
    .eq('id', inv.id)
    .maybeSingle()
  const r = row as { token?: string | null; companies?: { name: string; deleted_at: string | null } | null } | null
  if (!r?.companies || r.companies.deleted_at) return { success: false, error: 'Firma już nie istnieje', status: 404 }
  let token = r.token ?? null
  if (token && Date.now() - (linkSentAt.get(token) ?? 0) < 60_000) return { success: true, linkSent: true, email }
  if (!token) {
    token = newInviteToken()
    const { error } = await supabase.from('company_invitations').update({ token }).eq('id', inv.id)
    if (error) return { success: false, error: safeErrorText(error.message), status: 500 }
  }
  const sent = await trySendEmail(
    [email],
    `Приєднайтеся до компанії ${r.companies.name} – MiSK`,
    `Хтось, хто увійшов у ваш акаунт MiSK, хоче прийняти запрошення до компанії ${r.companies.name}.\n\nНатисніть кнопку, щоб приєднатися. Посилання підтверджує, що ця електронна адреса належить вам – без нього ніхто не приєднається до компанії на вашу адресу.\n\nЯкщо це були не ви, проігноруйте цей лист.`,
    { label: 'Приєднатися до компанії', url: `${appUrl()}/join/${token}` },
  )
  if (!sent) return { success: false, error: 'Не вдалося надіслати лист. Спробуйте за хвилину.', status: 502 }
  linkSentAt.set(token, Date.now())
  return { success: true, linkSent: true, email }
}

/**
 * „Zostań księgową tej firmy”: Właściciel albo Administrator dokłada sobie drugą rolę – Księgowa
 * (osobny wiersz company_users; unikat to user_id + company_id + role). Rola właściciela zostaje
 * (requireCompanyAccess bierze najmocniejszą), a firma pojawia się w Trybie księgowej tego samego konta.
 */
export async function addSelfAsAccountant(
  access: TeamAccess,
): Promise<{ success: true; already: boolean } | { success: false; error: string; status: number }> {
  // Superadmin ma pełny dostęp do każdej firmy, nawet bez własnego wiersza w company_users
  if (!access.isSuperAdmin && (!access.membership || !isTeamAdminRole(access.membership.role))) {
    return {
      success: false,
      error: 'Księgową siebie może dodać tylko Właściciel albo Administrator firmy',
      status: 403,
    }
  }
  const supabase = createServiceRoleClient()
  const { data: existing } = await supabase
    .from('company_users')
    .select('id')
    .eq('company_id', access.company.id)
    .eq('user_id', access.user.id)
    .eq('role', 'accountant')
    .limit(1)
  if (existing && existing.length > 0) return { success: true, already: true }
  const { error } = await supabase.from('company_users').insert({
    id: newCompanyUserId(),
    company_id: access.company.id,
    user_id: access.user.id,
    role: 'accountant',
    permissions: null,
  })
  if (error) return { success: false, error: safeErrorText(error.message), status: 500 }
  await logAccessEvent({
    companyId: access.company.id,
    action: 'granted',
    actor: { id: access.user.id, name: access.user.name },
    target: { userId: access.user.id, name: access.user.name, email: access.user.email },
    role: 'accountant',
    details: { source: 'self_accountant' },
  })
  return { success: true, already: false }
}

/** Czy zalogowana osoba ma w tej firmie (także) rolę Księgowa. */
export async function hasSelfAccountantRole(companyId: string, userId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('id')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .eq('role', 'accountant')
    .limit(1)
  return !!data && data.length > 0
}

/** Drugie oczekujące zaproszenie na ten sam adres (unikalny indeks, migracja 498): pierwsze wysłano przed chwilą. */
export const isInviteTaken = (e: { code?: string; message?: string } | null): boolean =>
  e?.code === '23505' && /one_pending_invite/.test(e.message ?? '')
export const INVITE_TAKEN = 'Zaproszenie na ten adres wysłano przed chwilą. Odśwież listę'
