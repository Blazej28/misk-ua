import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { roleLabel } from '@/lib/team'

export const dynamic = 'force-dynamic'

/** GET /api/messages/recipients?companyId= – osoby z firmy, do których można napisać (każda rola). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_users')
    .select('user_id, role, users:user_id (id, name, email)')
    .eq('company_id', companyId!)
  if (error) return NextResponse.json({ success: false, error: 'Nie udało się pobrać osób' }, { status: 500 })

  const byUser = new Map<string, { id: string; name: string; email: string; roles: string[] }>()
  for (const r of (data ?? []) as unknown as {
    user_id: string
    role: string
    users: { id: string; name: string | null; email: string | null } | null
  }[]) {
    if (!r.users || r.user_id === g.access.user.id) continue
    const cur = byUser.get(r.user_id) ?? {
      id: r.user_id,
      name: r.users.name || r.users.email || 'Użytkownik',
      email: r.users.email || '',
      roles: [],
    }
    cur.roles.push(roleLabel(r.role))
    byUser.set(r.user_id, cur)
  }
  const recipients = [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return NextResponse.json({ success: true, recipients }, { headers: { 'Cache-Control': 'no-store' } })
}
