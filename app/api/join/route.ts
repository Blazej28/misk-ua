import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { acceptInvitation, appUrl, teamManagerEmails, trySendEmail, type InvitationRow } from '@/lib/team-server'
import { roleLabel } from '@/lib/team'

export const dynamic = 'force-dynamic'

const INV_COLS = 'id, company_id, kind, email, role, permissions, status, expires_at'

/** GET /api/join → zaproszenia na mój adres, moje prośby i czy mam już jakąś firmę. */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ success: false, error: 'Zaloguj się' }, { status: 401 })
  const supabase = createServiceRoleClient()

  const [invRes, reqRes, linksRes] = await Promise.all([
    supabase
      .from('company_invitations')
      .select(`${INV_COLS}, created_by, companies:company_id (name, nip, deleted_at)`)
      .eq('kind', 'invite')
      .eq('status', 'pending')
      .eq('email', user.email.toLowerCase()),
    supabase
      .from('company_invitations')
      .select('id, status, created_at, decided_at, role, companies:company_id (name, nip)')
      .eq('kind', 'request')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.from('company_users').select('company_id, companies!inner(deleted_at)').eq('user_id', user.id).is('companies.deleted_at', null),
  ])

  type Inv = InvitationRow & { created_by: string | null; companies: { name: string; nip: string | null; deleted_at: string | null } | null }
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
      roleLabel: roleLabel(i.role),
      invitedBy: i.created_by ? inviterName.get(i.created_by) ?? null : null,
    })),
    requests: ((reqRes.data ?? []) as unknown as {
      id: string
      status: string
      created_at: string
      decided_at: string | null
      role: string
      companies: { name: string; nip: string | null } | null
    }[]).map(r => ({
      id: r.id,
      status: r.status,
      created_at: r.created_at,
      company: r.companies?.name ?? 'Firma usunięta',
      nip: r.companies?.nip ?? null,
    })),
  })
}

/**
 * POST /api/join
 * { action: 'request', nip, message } – prośba o dostęp do firmy o tym NIP
 * { action: 'accept' | 'decline', invitationId } – odpowiedź na zaproszenie
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ success: false, error: 'Zaloguj się' }, { status: 401 })
  let body: { action?: string; nip?: string; message?: string; invitationId?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Nieprawidłowe żądanie' }, { status: 400 })
  }
  const supabase = createServiceRoleClient()

  if (body.action === 'accept' || body.action === 'decline') {
    const { data: inv } = await supabase
      .from('company_invitations')
      .select(INV_COLS)
      .eq('id', body.invitationId ?? '')
      .maybeSingle()
    if (!inv) return NextResponse.json({ success: false, error: 'Nie znaleziono zaproszenia' }, { status: 404 })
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
    const res = await acceptInvitation(inv as InvitationRow, user)
    if (!res.success) return NextResponse.json(res, { status: res.status })
    return NextResponse.json(res)
  }

  if (body.action !== 'request') {
    return NextResponse.json({ success: false, error: 'Nieznana akcja' }, { status: 400 })
  }

  const nip = (body.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) {
    return NextResponse.json({ success: false, error: 'NIP musi mieć 10 cyfr' }, { status: 400 })
  }
  const { data: companies } = await supabase
    .from('companies')
    .select('id, name')
    .eq('nip', nip)
    .is('deleted_at', null)
  if (!companies || companies.length === 0) {
    return NextResponse.json(
      {
        success: false,
        error: 'Nie ma jeszcze firmy z tym NIP. Poproś właściciela o zaproszenie albo dodaj firmę samodzielnie.',
      },
      { status: 404 },
    )
  }

  const message = (body.message ?? '').trim().slice(0, 500) || null
  const { data: myLinks } = await supabase
    .from('company_users')
    .select('company_id')
    .eq('user_id', user.id)
    .in('company_id', companies.map(c => c.id))
  const mine = new Set((myLinks ?? []).map(l => l.company_id))
  const targets = companies.filter(c => !mine.has(c.id))
  if (targets.length === 0) {
    return NextResponse.json({ success: false, error: 'Masz już dostęp do tej firmy' }, { status: 409 })
  }

  let created = 0
  for (const c of targets) {
    const { error } = await supabase.from('company_invitations').insert({
      company_id: c.id,
      kind: 'request',
      email: user.email.toLowerCase(),
      user_id: user.id,
      message,
      created_by: user.id,
    })
    if (error) {
      // unikalny indeks: prośba już czeka
      if (error.code === '23505') continue
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }
    created++
    const managers = await teamManagerEmails(c.id)
    await trySendEmail(
      managers,
      `${user.name} prosi o dostęp do firmy ${c.name}`,
      `${user.name} (${user.email}) prosi o dostęp do firmy ${c.name} w aplikacji MiSKA – Moja Interaktywna Super Księgowa.` +
        (message ? `\n\nWiadomość: ${message}` : '') +
        `\n\nWejdź w „Użytkownicy i uprawnienia”, aby zaakceptować prośbę i wybrać, co ta osoba może robić.`,
      { label: 'Rozpatrz prośbę', url: `${appUrl()}/users` },
    )
  }

  return NextResponse.json({
    success: true,
    company: targets[0].name,
    alreadyPending: created === 0,
  })
}
