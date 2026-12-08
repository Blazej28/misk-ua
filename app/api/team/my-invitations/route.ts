import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { exactILike, sendInvitationLink, type InvitationRow } from '@/lib/team-server'
import { INVITE_BANNER_TEXTS as T } from '@/lib/invite-banner-texts'

export const dynamic = 'force-dynamic'

const INV_COLS = 'id, company_id, kind, email, role, permissions, status, expires_at'

/**
 * GET /api/team/my-invitations → oczekujące zaproszenia do firm dla zalogowanej osoby (po jej adresie e-mail).
 * Baner na górze panelu: osoba z kontem (np. księgowa) widzi kolejną firmę; dołącza linkiem z e-maila („Poślij link”).
 */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ success: false, error: T.login }, { status: 401 })
  // Podgląd superadmina „jako ta osoba” nie może przyjmować zaproszeń w jej imieniu
  if (user.previewBy) return NextResponse.json({ success: true, invitations: [] })
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_invitations')
    .select('id, company_id, role, expires_at, created_by, companies:company_id (name, deleted_at)')
    .eq('kind', 'invite')
    .eq('status', 'pending')
    .ilike('email', exactILike(user.email.trim()))
    .order('created_at', { ascending: false })
    .limit(10)
  type Row = {
    id: string
    company_id: string
    role: string
    expires_at: string | null
    created_by: string | null
    companies: { name: string; deleted_at: string | null } | null
  }
  const now = Date.now()
  const rows = ((data ?? []) as unknown as Row[]).filter(
    r => r.companies && !r.companies.deleted_at && (!r.expires_at || new Date(r.expires_at).getTime() > now),
  )
  // Firmy, w których ta osoba już jest, pomijamy (zaproszenie i tak niczego nie zmieni)
  const { data: mine } = await supabase.from('company_users').select('company_id').eq('user_id', user.id)
  const have = new Set((mine ?? []).map(m => m.company_id as string))
  // Kto zaprasza (created_by nie ma klucza obcego, więc imiona osobnym zapytaniem)
  const inviterIds = [...new Set(rows.map(r => r.created_by).filter((x): x is string => !!x))]
  const names = new Map<string, string>()
  if (inviterIds.length > 0) {
    const { data: us } = await supabase.from('users').select('id, name').in('id', inviterIds)
    for (const u of us ?? []) names.set(u.id as string, (u.name as string) ?? '')
  }
  return NextResponse.json({
    success: true,
    invitations: rows
      .filter(r => !have.has(r.company_id))
      .map(r => ({
        id: r.id,
        companyId: r.company_id,
        company: r.companies!.name,
        role: r.role,
        from: (r.created_by && names.get(r.created_by)) || null,
      })),
  })
}

/** POST /api/team/my-invitations { id, action: 'accept' | 'decline' } – 'accept' wysyła link z zaproszeniem na e-mail */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ success: false, error: T.login }, { status: 401 })
  if (user.previewBy) return NextResponse.json({ success: false, error: T.badRequest }, { status: 403 })
  let body: { id?: string; action?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: T.badRequest }, { status: 400 })
  }
  if (!body.id || (body.action !== 'accept' && body.action !== 'decline')) {
    return NextResponse.json({ success: false, error: T.badRequest }, { status: 400 })
  }
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('company_invitations').select(INV_COLS).eq('id', body.id).maybeSingle()
  if (!inv || (inv.email ?? '').toLowerCase() !== user.email.trim().toLowerCase()) {
    return NextResponse.json({ success: false, error: T.notFound }, { status: 404 })
  }
  if (body.action === 'decline') {
    if (inv.status !== 'pending') return NextResponse.json({ success: false, error: T.notFound }, { status: 409 })
    await supabase
      .from('company_invitations')
      .update({ status: 'rejected', user_id: user.id, decided_by: user.id, decided_at: new Date().toISOString() })
      .eq('id', inv.id)
    return NextResponse.json({ success: true })
  }
  // Dołączenie tylko z linku z e-maila (potwierdza adres): „accept” wysyła link na zaproszony adres
  const res = await sendInvitationLink(inv as InvitationRow, user)
  if (!res.success) return NextResponse.json(res, { status: res.status })
  return NextResponse.json(res)
}
