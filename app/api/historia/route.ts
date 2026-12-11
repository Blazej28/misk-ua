import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { clearHistory, companyHistory } from '@/lib/activity-log/server'
import { AL_T } from '@/lib/activity-log/texts'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** GET /api/historia?company_id=&actor=&q=&before= — historia działań firmy (Właściciel, Administrator, superadmin). */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role)) return NextResponse.json({ error: AL_T.noAccess }, { status: 403 })
  try {
    const r = await companyHistory(companyId!, { actor: p.get('actor'), q: p.get('q'), beforeId: Number(p.get('before')) || null })
    return NextResponse.json({ ...r, canClear: g.access.isSuperAdmin || g.access.role === 'company_owner' })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/** DELETE /api/historia { company_id, before: 'RRRR-MM-DD' } — czyści historię sprzed daty. Tylko Właściciel firmy (albo superadmin). */
export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; before?: string }
  const g = await requireCompanyAccess(body.company_id)
  if (g.error) return g.error
  const owner = g.access.isSuperAdmin || g.access.role === 'company_owner'
  if (!owner) return NextResponse.json({ error: AL_T.onlyOwner }, { status: 403 })
  if (!body.before || !/^\d{4}-\d{2}-\d{2}$/.test(body.before)) return NextResponse.json({ error: AL_T.giveDate }, { status: 400 })
  try {
    const n = await clearHistory(body.company_id!, `${body.before}T00:00:00Z`)
    // Ślad, kto i kiedy wyczyścił (sam nie do cofnięcia)
    await createServiceRoleClient()
      .from('company_activity_log')
      .insert({
        company_id: body.company_id,
        actor: g.access.previewBy?.id ?? g.access.user.id,
        op_id: `clear:${Date.now()}`,
        table_name: 'company_activity_log',
        action: 'DELETE',
        record_label: AL_T.clearedEntry(body.before),
        undoable: false,
        undo_block: AL_T.clearedEntry(body.before),
      })
    return NextResponse.json({ ok: true, count: n })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
