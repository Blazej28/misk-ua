import { TAX_ID_T, hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { apiError } from '@/lib/http/api-errors'
import { emailTrustedForMatching } from '@/lib/auth/trusted-email'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { sendInvitationLink, type InvitationRow } from '@/lib/team-server'
import { reportNipAttempt, requestMeta, requestJoinCompany } from '@/lib/join-request'
import { accessLabel } from '@/lib/team'
import { cleanPosition } from '@/lib/join-positions'
import { ipRateLimited, keyRateLimited } from '@/lib/security/ip-rate-limit'

export const dynamic = 'force-dynamic'

const INV_COLS = 'id, company_id, kind, email, role, permissions, status, expires_at'

/** GET /api/join → zaproszenia na mój adres, moje prośby i czy mam już jakąś firmę. */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return apiError(401, 'login')
  const supabase = createServiceRoleClient()
  // Zaproszenia na adres e-mail tylko dla konta z potwierdzonym adresem (przegląd 15.12, D-L11)
  const trusted = await emailTrustedForMatching(user.id)

  const [invRes, reqRes, linksRes] = await Promise.all([
    supabase
      .from('company_invitations')
      .select(`${INV_COLS}, created_by, companies:company_id (name, nip, deleted_at)`)
      .eq('kind', 'invite')
      .eq('status', 'pending')
      .eq('email', trusted ? user.email.toLowerCase() : ''),
    supabase
      .from('company_invitations')
      .select('id, status, created_at, decided_at, role, companies:company_id (name, nip)')
      .eq('kind', 'request')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('company_users')
      .select('company_id, companies!inner(deleted_at)')
      .eq('user_id', user.id)
      .is('companies.deleted_at', null),
  ])

  type Inv = InvitationRow & {
    created_by: string | null
    companies: { name: string; nip: string | null; deleted_at: string | null } | null
  }
  const invites = ((invRes.data ?? []) as unknown as Inv[]).filter(
    i => i.companies && !i.companies.deleted_at && (!i.expires_at || new Date(i.expires_at) > new Date()),
  )
  const inviterIds = [...new Set(invites.map(i => i.created_by).filter(Boolean))] as string[]
  const { data: inviters } = inviterIds.length
    ? await supabase.from('users').select('id, name').in('id', inviterIds)
    : { data: [] as { id: string; name: string }[] }
  const inviterName = new Map((inviters ?? []).map(u => [u.id, u.name]))

  return NextResponse.json({
    success: true,
    user: { name: user.name, email: user.email, role: user.role },
    hasCompanies: (linksRes.data ?? []).length > 0,
    invitations: invites.map(i => ({
      id: i.id,
      company: i.companies!.name,
      nip: i.companies!.nip,
      role: i.role,
      roleLabel: accessLabel(i.role, i.permissions),
      invitedBy: i.created_by ? (inviterName.get(i.created_by) ?? null) : null,
    })),
    requests: (
      (reqRes.data ?? []) as unknown as {
        id: string
        status: string
        created_at: string
        decided_at: string | null
        role: string
        companies: { name: string; nip: string | null } | null
      }[]
    ).map(r => ({
      id: r.id,
      status: r.status,
      created_at: r.created_at,
      company: !r.companies
        ? 'Firma usunięta'
        : r.status === 'accepted'
          ? r.companies.name
          : `Firma o NIP ${r.companies.nip ?? '—'}`,
      nip: r.companies?.nip ?? null,
    })),
  })
}

/**
 * POST /api/join
 * { action: 'request', nip, message } – prośba o dostęp do firmy o tym NIP
 * { action: 'accept' | 'decline', invitationId } – odpowiedź na zaproszenie ('accept' wysyła link z zaproszeniem na e-mail)
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return apiError(401, 'login')
  let body: { action?: string; nip?: string; message?: string; position?: string; invitationId?: string }
  try {
    body = await request.json()
  } catch {
    return apiError(400, 'invalid_request')
  }
  const supabase = createServiceRoleClient()

  if (body.action === 'accept' || body.action === 'decline') {
    const { data: inv } = await supabase
      .from('company_invitations')
      .select(INV_COLS)
      .eq('id', body.invitationId ?? '')
      .maybeSingle()
    if (!inv) return apiError(404, 'invitation_not_found')
    if ((inv.email ?? '').toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json({ success: false, error: 'To zaproszenie jest dla innego adresu' }, { status: 403 })
    }
    if (body.action === 'decline') {
      await supabase
        .from('company_invitations')
        .update({ status: 'rejected', user_id: user.id, decided_by: user.id, decided_at: new Date().toISOString() })
        .eq('id', inv.id)
        .eq('status', 'pending')
      return NextResponse.json({ success: true })
    }
    // Dołączenie tylko z linku z e-maila: „Przyjmij” wysyła link na zaproszony adres
    const res = await sendInvitationLink(inv as InvitationRow, user)
    if (!res.success) return NextResponse.json(res, { status: res.status })
    return NextResponse.json(res)
  }

  if (body.action !== 'request') {
    return apiError(400, 'unknown_action')
  }

  const nip = (body.nip ?? '').replace(/\D/g, '')
  if (!hasCompanyCodeLength(nip)) {
    return NextResponse.json({ success: false, error: TAX_ID_T.format }, { status: 400 })
  }
  // Każda prośba to e-mail, push i WhatsApp do właściciela: limit na osobę i na adres (audyt P4-02)
  if (
    (await keyRateLimited('join-request', user.id, 5, 60 * 60 * 1000)) ||
    (await keyRateLimited('join-request-day', user.id, 15, 24 * 60 * 60 * 1000)) ||
    (await ipRateLimited('join-request-ip', request.headers, 10, 60 * 60 * 1000))
  )
    return NextResponse.json({ success: false, error: 'Za dużo próśb. Spróbuj ponownie później.' }, { status: 429 })
  const { data: companies } = await supabase.from('companies').select('id, name').eq('nip', nip).is('deleted_at', null)
  if (!companies || companies.length === 0) {
    return NextResponse.json(
      {
        success: false,
        error: 'Компанії з таким кодом ще немає. Попросіть власника про запрошення або додайте компанію самостійно.',
      },
      { status: 404 },
    )
  }

  const message = (body.message ?? '').trim().slice(0, 500) || null
  const { data: myLinks } = await supabase
    .from('company_users')
    .select('company_id')
    .eq('user_id', user.id)
    .in(
      'company_id',
      companies.map(c => c.id),
    )
  const mine = new Set((myLinks ?? []).map(l => l.company_id))
  const targets = companies.filter(c => !mine.has(c.id))
  if (targets.length === 0) {
    return NextResponse.json({ success: false, error: 'Masz już dostęp do tej firmy' }, { status: 409 })
  }

  let created = 0
  for (const c of targets) {
    const jr = await requestJoinCompany(
      c,
      { id: user.id, name: user.name, email: user.email },
      message,
      cleanPosition(body.position),
    )
    if (jr.status === 'error') return NextResponse.json({ success: false, error: jr.error }, { status: 500 })
    if (jr.status === 'created') {
      created++
      await reportNipAttempt({
        meta: requestMeta(request),
        message,
        position: cleanPosition(body.position),
        company: c,
        nip,
        name: user.name,
        email: user.email,
        userId: user.id,
        source: 'add_company',
        joinRequested: true,
      }).catch(() => undefined)
    }
  }

  return NextResponse.json({
    success: true,
    // Nazwy firmy nie podajemy: kto zna tylko NIP, nie dowie się stąd, jak firma nazywa się w programie
    company: `firmy o NIP ${nip}`,
    alreadyPending: created === 0,
  })
}
