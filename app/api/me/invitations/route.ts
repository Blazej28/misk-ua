import { emailTrustedForMatching } from '@/lib/auth/trusted-email'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { exactILike } from '@/lib/team-server'
import { accessLabel } from '@/lib/team'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/me/invitations → oczekujące zaproszenia do firm na adres zalogowanej osoby.
 * Okno „Masz dostęp do firmy …” i dzwonek pokazują je od razu po zalogowaniu, bez szukania maila.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const email = (u.user.email ?? '').trim()
  if (!email) return NextResponse.json({ invitations: [] })
  // Konto demo z niepotwierdzonym adresem nie widzi zaproszeń na ten adres (przegląd 15.12, D-L11)
  if (!(await emailTrustedForMatching(u.user.id))) return NextResponse.json({ invitations: [] })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_invitations')
    .select(
      'id, company_id, role, permissions, created_at, expires_at, companies:company_id (name, deleted_at), created_by',
    )
    .eq('kind', 'invite')
    .eq('status', 'pending')
    .ilike('email', exactILike(email))
    .order('created_at', { ascending: false })
  if (error)
    return NextResponse.json(
      { invitations: [], error: safeErrorText(error?.message) },
      { status: safeErrorStatus(error?.message) },
    )
  type Row = {
    id: string
    company_id: string
    role: string
    permissions: string[] | null
    created_at: string
    expires_at: string | null
    companies: { name: string; deleted_at: string | null } | null
    created_by: string | null
  }
  const now = Date.now()
  const rows = ((data ?? []) as unknown as Row[]).filter(
    r => r.companies && !r.companies.deleted_at && (!r.expires_at || new Date(r.expires_at).getTime() > now),
  )
  // Kto zaprosił (created_by nie ma klucza obcego, więc imiona osobnym zapytaniem)
  const inviterIds = [...new Set(rows.map(r => r.created_by).filter((x): x is string => !!x))]
  const names = new Map<string, string>()
  if (inviterIds.length) {
    const { data: us } = await supabase.from('users').select('id, name').in('id', inviterIds)
    for (const x of (us ?? []) as { id: string; name: string | null }[]) if (x.name) names.set(x.id, x.name)
  }
  const invitations = rows.map(r => ({
    id: r.id,
    companyId: r.company_id,
    companyName: r.companies!.name,
    role: r.role,
    roleLabel: accessLabel(r.role, r.permissions),
    invitedBy: (r.created_by && names.get(r.created_by)) || null,
    createdAt: r.created_at,
  }))
  return NextResponse.json({ invitations }, { headers: { 'Cache-Control': 'no-store' } })
}
