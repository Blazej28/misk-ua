import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { acceptInvitation, type InvitationRow } from '@/lib/team-server'
import { roleLabel } from '@/lib/team'

export const dynamic = 'force-dynamic'

function maskEmail(e: string) {
  const [name, domain] = e.split('@')
  if (!domain) return e
  return `${name.slice(0, 2)}${'•'.repeat(Math.max(1, name.length - 2))}@${domain}`
}

async function load(token: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_invitations')
    .select('id, company_id, kind, email, role, permissions, status, expires_at, requester_name, requester_phone, companies:company_id (name, deleted_at)')
    .eq('token', token)
    .eq('kind', 'invite')
    .maybeSingle()
  return data as (InvitationRow & { requester_name?: string | null; requester_phone?: string | null; companies: { name: string; deleted_at: string | null } | null }) | null
}

/** GET /api/join/[token] → podstawowe dane zaproszenia (bez logowania). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const inv = await load(token)
  if (!inv || !inv.companies || inv.companies.deleted_at) {
    return NextResponse.json({ success: false, error: 'Zaproszenie nie istnieje' }, { status: 404 })
  }
  const user = await getSessionUser()
  const expired = !!inv.expires_at && new Date(inv.expires_at) < new Date()
  const open = !user && inv.status === 'pending' && !expired
  // Czy na zaproszony adres jest już konto: strona pokazuje wtedy od razu pole hasła zamiast rejestracji.
  // Tylko dla aktywnego zaproszenia (link trafia wyłącznie na ten adres).
  let hasAccount = false
  if (open && inv.email) {
    const pattern = inv.email.trim().replace(/[\\%_]/g, (m: string) => '\\' + m)
    const { data: rows } = await createServiceRoleClient()
      .from('users')
      .select('id, is_demo')
      .ilike('email', pattern)
      .limit(1)
    const row = rows?.[0] as { is_demo?: boolean } | undefined
    hasAccount = !!row && row.is_demo !== true
  }
  return NextResponse.json({
    hasAccount,
    success: true,
    company: inv.companies.name,
    role: roleLabel(inv.role),
    status: expired && inv.status === 'pending' ? 'expired' : inv.status,
    email: user && user.email.toLowerCase() === (inv.email ?? '').toLowerCase() ? inv.email : maskEmail(inv.email ?? ''),
    loggedInAs: user ? user.email : null,
    emailMatches: !!user && user.email.toLowerCase() === (inv.email ?? '').toLowerCase(),
    // Pełny adres tylko dla rejestracji z tego linku (niezalogowany, zaproszenie aktywne): formularz wpisuje go
    // i blokuje, a /api/auth/register i tak odrzuci inny adres. Link trafia tylko na zaproszony e-mail.
    registerEmail: !user && inv.status === 'pending' && !expired ? inv.email : null,
    // Zatwierdzona prośba z rejestracji: imię i telefon, które osoba już podała (bez wpisywania drugi raz)
    registerName: !user && inv.status === 'pending' && !expired ? inv.requester_name ?? null : null,
    registerPhone: !user && inv.status === 'pending' && !expired ? inv.requester_phone ?? null : null,
  })
}

/** POST /api/join/[token] → przyjęcie zaproszenia przez zalogowaną osobę. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ success: false, error: 'Zaloguj się' }, { status: 401 })
  const inv = await load(token)
  if (!inv) return NextResponse.json({ success: false, error: 'Zaproszenie nie istnieje' }, { status: 404 })
  const res = await acceptInvitation(inv, user, { viaToken: true })
  if (!res.success) return NextResponse.json(res, { status: res.status })
  return NextResponse.json({ ...res, userId: user.id })
}
