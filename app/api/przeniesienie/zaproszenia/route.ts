import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds, requireCompanyAccess } from '@/lib/auth/company-access'
import { trySendEmail, appUrl } from '@/lib/team-server'
import { logAccessEvent } from '@/lib/access-history'
import {
  INVITE_COLS,
  canConfirmOwner,
  canInviteOwner,
  contactMatches,
  companyHasOwner,
  createOwnerInvite,
  grantOwnerFromInvite,
  invitesDbError,
} from '@/lib/przeniesienie/client-server'

export const dynamic = 'force-dynamic'

/** Role biura w firmie klienta (jak COMPANY_ACCOUNTANT_ROLES w lib/auth/company-access.ts). */
const OFFICE_ROLES = new Set(['accountant', 'accountant_admin'])

const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** Zaproszenie właściciela wysyła i potwierdza Księgowa tej firmy, Właściciel, Administrator albo superadmin. */
function roleDenied(a: { role: string | null; roles?: string[]; isSuperAdmin: boolean }) {
  if (canInviteOwner(a.role, a.roles, a.isSuperAdmin)) return null
  return NextResponse.json(
    { error: 'Zaproszenie właściciela wysyła księgowa, właściciel albo administrator firmy' },
    { status: 403 },
  )
}

/**
 * Firma ma już Właściciela: zapraszać innych może tylko on (Dostępy firmy). Księgowa nie może przez Panel Bomba
 * dodać drugiego właściciela do firmy klienta, który już korzysta z MiSK.
 */
const hasOwner = companyHasOwner

const ownerExists = () =>
  NextResponse.json(
    { error: 'Ta firma ma już właściciela w MiSK. Kolejne osoby zaprasza on w Firma → Dostępy firmy.' },
    { status: 409 },
  )

/** GET ?companyId – zaproszenia właściciela tej firmy i czy firma ma już właściciela. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const denied = roleDenied(g.access)
  if (denied) return denied
  const [{ data, error }, owner] = await Promise.all([
    createServiceRoleClient()
      .from('client_owner_invites')
      .select(INVITE_COLS)
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(20),
    hasOwner(companyId!),
  ])
  if (error) return invitesDbError(error)
  return NextResponse.json({ invites: data ?? [], hasOwner: owner }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST { company_id, owner_name, email, phone } – nowe zaproszenie właściciela (e-mail i/lub WhatsApp). */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = str(b.company_id, 80) || null
  const g = await requireCompanyAccess(companyId, { view: 'documents', write: true })
  if (g.error) return g.error
  const denied = roleDenied(g.access)
  if (denied) return denied
  if (await hasOwner(companyId!)) return ownerExists()
  const { data: company } = await createServiceRoleClient()
    .from('companies')
    .select('name')
    .eq('id', companyId!)
    .maybeSingle()
  const r = await createOwnerInvite({
    companyId: companyId!,
    companyName: (company?.name as string) ?? 'Twoja firma',
    user: g.access.user,
    ownerName: str(b.owner_name, 200) || null,
    email: str(b.email, 200) || null,
    phone: str(b.phone, 30) || null,
  })
  if (!r.ok) return NextResponse.json({ error: r.error, missing: r.missing }, { status: r.status })
  await logAccessEvent({
    companyId: companyId!,
    action: 'invited',
    actor: { id: g.access.user.id, name: g.access.user.name },
    target: { email: (r.invite.email as string | null) ?? (r.invite.phone as string | null) ?? null },
    role: 'company_owner',
    details: { source: 'panel_bomba_owner_invite' },
  })
  return NextResponse.json({
    invite: r.invite,
    emailSent: r.emailSent,
    whatsappSent: r.whatsappSent,
    whatsappLink: r.whatsappLink,
  })
}

/**
 * PATCH { company_id, id, action: 'confirm' | 'reject' | 'revoke' }
 * confirm – osoba, która kliknęła link, dostaje rolę Właściciel (księgowa potwierdziła, że to właściciel firmy);
 * reject – zgłoszenie odrzucone (osoba nie dostaje dostępu); revoke – wycofanie niewykorzystanego linku.
 */
export async function PATCH(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = str(b.company_id, 80) || null
  const g = await requireCompanyAccess(companyId, { view: 'documents', write: true })
  if (g.error) return g.error
  const denied = roleDenied(g.access)
  if (denied) return denied
  const id = str(b.id, 60)
  const action = str(b.action, 20)
  if (!['confirm', 'reject', 'revoke'].includes(action)) return apiError(400, 'unknown_operation')
  const db = createServiceRoleClient()
  const { data: inv, error } = await db
    .from('client_owner_invites')
    .select('id, status, email, phone, claimed_by, claimed_name, claimed_email, claimed_phone, created_by')
    .eq('id', id)
    .eq('company_id', companyId!)
    .maybeSingle()
  if (error) return invitesDbError(error)
  if (!inv) return NextResponse.json({ error: 'Nie ma takiego zaproszenia' }, { status: 404 })
  const decided = { decided_by: g.access.user.id, decided_at: new Date().toISOString() }

  if (action === 'revoke') {
    if (inv.status !== 'pending')
      return NextResponse.json({ error: 'To zaproszenie nie czeka już na klienta' }, { status: 409 })
    const { error: e } = await db
      .from('client_owner_invites')
      .update({ status: 'revoked', ...decided })
      .eq('id', id)
      .eq('status', 'pending')
    if (e) return invitesDbError(e)
    await logAccessEvent({
      companyId: companyId!,
      action: 'invite_revoked',
      actor: { id: g.access.user.id, name: g.access.user.name },
      target: {},
      role: 'company_owner',
      details: { source: 'panel_bomba_owner_invite' },
    })
    return NextResponse.json({ ok: true })
  }

  if (inv.status !== 'claimed' || !inv.claimed_by)
    return NextResponse.json({ error: 'Nikt jeszcze nie zgłosił się z tego zaproszenia' }, { status: 409 })

  if (action === 'reject') {
    const { data: rejected, error: e } = await db
      .from('client_owner_invites')
      .update({ status: 'rejected', ...decided })
      .eq('id', id)
      .eq('status', 'claimed')
      .select('id')
    if (e) return invitesDbError(e)
    if (!rejected?.length) return NextResponse.json({ error: 'To zgłoszenie zostało już rozpatrzone' }, { status: 409 })
    return NextResponse.json({ ok: true })
  }

  // Właściciela potwierdza księgowa (albo superadmin) i zawsze ktoś inny niż osoba z linku i autor zaproszenia
  if (!canConfirmOwner(g.access.role, g.access.roles, g.access.isSuperAdmin))
    return NextResponse.json({ error: 'Właściciela potwierdza księgowa tej firmy' }, { status: 403 })
  if (inv.claimed_by === g.access.user.id || inv.claimed_by === inv.created_by)
    return NextResponse.json(
      { error: 'Osoba z linku nie może potwierdzić sama siebie. Potwierdza inna osoba z biura.' },
      { status: 403 },
    )
  // Cztery oczy: autor zaproszenia nie potwierdza zgłoszenia z własnego linku (adres zaproszenia wybiera on, więc
  // mógłby wysłać link na swoją drugą skrzynkę i nadać rolę Właściciel drugiemu własnemu kontu). Potwierdza inna
  // księgowa z biura, a gdy w biurze nie ma nikogo innego – administrator MiSK (superadmin, ta sama trasa).
  if (inv.created_by && inv.created_by === g.access.user.id)
    return NextResponse.json(
      {
        error:
          'Zgłoszenie z Twojego zaproszenia potwierdza inna księgowa z biura. Gdy w biurze nie ma nikogo innego, właściciela potwierdza administrator MiSK – napisz na kontakt@mojasuperksiegowa.pl.',
        code: 'owner_four_eyes',
      },
      { status: 403 },
    )
  if (!g.access.isSuperAdmin) {
    // Samo potwierdzenie księgowej nie wystarcza: konto z linku musi mieć adres e-mail albo telefon, na który
    // wysłano zaproszenie. Inaczej (link przekazany dalej, inne konto) zgłoszenie zatwierdza administrator MiSK.
    if (!contactMatches(inv))
      return NextResponse.json(
        {
          error:
            'Konto, które kliknęło link, ma inny e-mail i telefon niż zaproszenie. Takie zgłoszenie zatwierdza administrator MiSK.',
          code: 'owner_contact_mismatch',
        },
        { status: 403 },
      )
    // Konto z linku nie może być księgową z tego samego biura (wspólni klienci) co osoba potwierdzająca
    // ani co autor zaproszenia (biuro, które zaprasza)
    const [mine, author, theirs] = await Promise.all([
      accountantCompanyIds(g.access.user.id),
      inv.created_by ? accountantCompanyIds(inv.created_by as string) : Promise.resolve([] as string[]),
      accountantCompanyIds(inv.claimed_by as string),
    ])
    const shared = new Set([...mine, ...author])
    if (theirs.some(id => shared.has(id)))
      return NextResponse.json(
        { error: 'Ta osoba pracuje w biurze rachunkowym. Właścicielem zostaje klient, nie biuro.' },
        { status: 403 },
      )
  }
  if (await hasOwner(companyId!)) return ownerExists()
  const { data: rows } = await db.from('company_users').select('role, user_id').eq('company_id', companyId!)
  const has = ((rows ?? []) as { role: string; user_id: string }[]).filter(r => r.user_id === inv.claimed_by)
  // Księgowa tej firmy nie zostaje jej właścicielem z linku (Właściciela nadaje tylko Właściciel albo superadmin)
  if (has.some(r => OFFICE_ROLES.has(r.role)) && !g.access.isSuperAdmin)
    return NextResponse.json(
      { error: 'Ta osoba jest księgową tej firmy. Właścicielem zostaje klient, nie biuro.' },
      { status: 403 },
    )
  const granted = await grantOwnerFromInvite({
    companyId: companyId!,
    inviteId: id,
    claimant: { id: inv.claimed_by, name: inv.claimed_name, email: inv.claimed_email },
    actor: { id: g.access.user.id, name: g.access.user.name },
  })
  if (granted.error) return invitesDbError(granted.error)
  if (!granted.ok) return NextResponse.json({ error: 'To zgłoszenie zostało już rozpatrzone' }, { status: 409 })
  const { data: company } = await db.from('companies').select('name').eq('id', companyId!).maybeSingle()
  if (inv.claimed_email)
    await trySendEmail(
      [inv.claimed_email as string],
      `Masz dostęp do firmy ${company?.name ?? ''} w MiSK`,
      `Księgowa potwierdziła, że jesteś właścicielem firmy ${company?.name ?? ''}. Firma jest już na Twojej liście firm w MiSK.`,
      { label: 'Otwórz MiSK', url: `${appUrl()}/client` },
    )
  return NextResponse.json({ ok: true })
}
