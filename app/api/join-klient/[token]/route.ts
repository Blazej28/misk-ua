import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { accountantCompanyIds } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import {
  grantOwnerFromInvite,
  notifyInviteClaimed,
  notifyOwnerJoinedAtOnce,
  ownerJoinsAtOnce,
} from '@/lib/przeniesienie/client-server'
import { emailConfirmedByCode, requestEmailCode, verifyEmailCode } from '@/lib/auth/email-code'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { loginClientIp } from '@/lib/auth/login-throttle'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { cleanUiLanguage, LANG_COOKIE } from '@/lib/i18n/core'

export const dynamic = 'force-dynamic'

/**
 * Zaproszenie właściciela firmy założonej przez biuro (Panel Bomba, skrypt 413).
 * GET – nazwa firmy i stan (bez logowania); POST – zalogowana osoba zgłasza się jako właściciel.
 * Konto z e-mailem z zaproszenia dostaje dostęp od razu (gdy adres nie był jeszcze potwierdzony kodem: 202
 * needsEmailCode i kod z e-maila w { emailCode }); każde inne zgłoszenie czeka na potwierdzenie księgowej.
 */
async function load(token: string) {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null
  const { data, error } = await createServiceRoleClient()
    .from('client_owner_invites')
    .select(
      'id, company_id, status, email, expires_at, claimed_by, created_by, companies:company_id (name, deleted_at)',
    )
    .eq('token', token)
    .maybeSingle()
  if (error && !isMissingTable(error)) console.error('[join-klient]', error.message)
  return data as {
    id: string
    company_id: string
    status: string
    email: string | null
    expires_at: string
    claimed_by: string | null
    created_by: string | null
    companies: { name: string; deleted_at: string | null } | null
  } | null
}

function view(inv: NonNullable<Awaited<ReturnType<typeof load>>>, userId: string | null) {
  const expired = new Date(inv.expires_at) < new Date()
  const status =
    inv.status === 'pending' && expired
      ? 'expired'
      : inv.status === 'claimed' && inv.claimed_by !== userId
        ? 'taken'
        : inv.status
  return { company: inv.companies?.name ?? '', status }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const inv = await load(token)
  if (!inv || !inv.companies || inv.companies.deleted_at)
    return NextResponse.json({ error: 'Zaproszenie nie istnieje' }, { status: 404 })
  const user = await getSessionUser()
  return NextResponse.json({ ...view(inv, user?.id ?? null), loggedInAs: user?.email ?? null })
}

/**
 * Pełne prawa od razu tylko dla adresu potwierdzonego kodem z e-maila (SEC-07). Null = adres potwierdzony; inaczej
 * odpowiedź do przeglądarki: 202 (kod wysłany) albo błąd.
 */
async function requireEmailCode(req: NextRequest, email: string): Promise<NextResponse | null> {
  const body = (await req.json().catch(() => ({}))) as { emailCode?: unknown }
  const code = typeof body.emailCode === 'string' ? body.emailCode : ''
  const fail = (error: string, status: number) => NextResponse.json({ error, needsEmailCode: true }, { status })
  if (code) {
    if (await ipRateLimited('email-code-verify', req.headers, 20, 15 * 60 * 1000)) return fail(AUTH_T.codeTooMany, 429)
    const checked = await verifyEmailCode('register', email, code, true)
    return checked.ok ? null : fail(checked.error, 400)
  }
  try {
    if (await emailConfirmedByCode(email)) return null
  } catch (e) {
    console.error('[join-klient] potwierdzenie adresu:', (e as Error).message)
  }
  const sent = await requestEmailCode('register', email, loginClientIp(req.headers), true, {
    lang: cleanUiLanguage(req.cookies.get(LANG_COOKIE)?.value),
    message: 'join',
  })
  if (!sent.ok) return fail(sent.error, sent.status)
  return NextResponse.json({ needsEmailCode: true, message: AUTH_T.codeSent }, { status: 202 })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const user = await getSessionUser()
  if (!user) return apiError(401, 'login')
  const inv = await load(token)
  if (!inv || !inv.companies || inv.companies.deleted_at)
    return NextResponse.json({ error: 'Zaproszenie nie istnieje' }, { status: 404 })
  const v = view(inv, user.id)
  if (v.status === 'claimed') return NextResponse.json(v)
  if (v.status !== 'pending')
    return NextResponse.json(
      { ...v, error: 'To zaproszenie jest już nieaktualne. Poproś księgową o nowe.' },
      { status: 409 },
    )
  // Księgowa (biuro) tej firmy nie zgłasza się jako jej właściciel: rolę Właściciel dostaje klient
  if ((await accountantCompanyIds(user.id)).includes(inv.company_id))
    return NextResponse.json(
      { ...v, error: 'Jesteś księgową tej firmy. Ten link jest dla właściciela firmy.' },
      { status: 403 },
    )
  const atOnce = await ownerJoinsAtOnce({
    companyId: inv.company_id,
    inviteEmail: inv.email,
    createdBy: inv.created_by,
    user: { id: user.id, email: user.email },
  }).catch(e => {
    console.error('[join-klient] sprawdzenie:', (e as Error).message)
    return false
  })
  if (atOnce) {
    const refused = await requireEmailCode(req, user.email)
    if (refused) return refused
  }
  // Zgłoszenie tylko raz: warunek na status chroni przed dwiema osobami klikającymi ten sam link naraz
  const { data, error } = await createServiceRoleClient()
    .from('client_owner_invites')
    .update({
      status: 'claimed',
      claimed_by: user.id,
      claimed_name: user.name,
      claimed_email: user.email,
      claimed_phone: user.phone ?? null,
      claimed_at: new Date().toISOString(),
    })
    .eq('id', inv.id)
    .eq('status', 'pending')
    .select('id')
  if (error) return NextResponse.json({ error: 'Nie udało się zapisać zgłoszenia' }, { status: 500 })
  if (!data?.length) return NextResponse.json({ status: 'taken', company: v.company }, { status: 409 })
  if (atOnce) {
    const person = { id: user.id, name: user.name, email: user.email }
    const r = await grantOwnerFromInvite({
      companyId: inv.company_id,
      inviteId: inv.id,
      claimant: person,
      actor: person,
      source: 'owner_invite_email_match',
    })
    if (r.ok) {
      await notifyOwnerJoinedAtOnce({
        companyName: v.company,
        createdBy: inv.created_by,
        owner: { name: user.name, email: user.email },
      }).catch(e => console.error('[join-klient] powiadomienie superadmina:', (e as Error).message))
      return NextResponse.json({ status: 'confirmed', company: v.company })
    }
  }
  await notifyInviteClaimed({
    companyId: inv.company_id,
    companyName: v.company,
    createdBy: inv.created_by,
    claimant: { name: user.name, email: user.email },
  }).catch(e => console.error('[join-klient] powiadomienie:', (e as Error).message))
  return NextResponse.json({ status: 'claimed', company: v.company })
}
