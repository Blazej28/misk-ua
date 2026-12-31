import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { SHARE_TEXTS as T } from '@/lib/accountant-share-texts'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/**
 * POST /api/team/members/[id]/share → właściciel (albo administrator) potwierdza dostęp, który księgowa
 * udostępniła innej księgowej. Cofnięcie = DELETE /api/team/members/[id].
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: m } = await supabase
    .from('company_users')
    .select('id, company_id, user_id, role, shared_by')
    .eq('id', id)
    .maybeSingle()
  if (!m) return NextResponse.json({ success: false, error: T.notFound }, { status: 404 })
  const { access, error } = await getTeamAccess(m.company_id as string)
  if (error) return error
  // Potwierdza właściciel albo administrator, nie główna księgowa i nie osoba, która udostępniła (przegląd 15.12, D-L9)
  if (!access.canManage || access.chiefOnly || m.shared_by === access.user.id) return forbidden()
  if (!m.shared_by) return NextResponse.json({ success: false, error: T.notShared }, { status: 400 })
  const { error: upErr } = await supabase
    .from('company_users')
    .update({ share_status: 'confirmed', share_decided_at: new Date().toISOString() })
    .eq('id', id)
  if (upErr)
    return NextResponse.json(
      { success: false, error: safeErrorText(upErr?.message) },
      { status: safeErrorStatus(upErr?.message) },
    )
  await logAccessEvent({
    companyId: m.company_id as string,
    action: 'share_confirmed',
    actor: { id: access.user.id, name: access.user.name },
    target: await personOf(m.user_id as string),
    role: (m.role as string) ?? 'accountant',
    details: { member_id: id, shared_by: m.shared_by },
  })
  return NextResponse.json({ success: true })
}
