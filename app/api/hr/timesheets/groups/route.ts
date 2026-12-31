import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { safeErrorStatus } from '@/lib/security/safe-error'
import { requireHrAccess } from '@/lib/hr/access'
import { groupSchema } from '@/lib/hr/timesheets/schema'
import { TT } from '@/lib/hr/timesheets/texts'

export const dynamic = 'force-dynamic'

/** Grupy (brygady) i ich brygadziści – zakłada i zmienia tylko osoba z Kadrami. */
export async function POST(request: NextRequest) {
  const parsed = groupSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane')
  const g = parsed.data
  const auth = await requireHrAccess(g.company_id, { write: true })
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()

  // brygadziści tylko spośród osób firmy, pracownicy tylko z kartoteki firmy
  const [{ data: members }, { data: workers }] = await Promise.all([
    g.leader_user_ids.length
      ? supabase.from('company_users').select('user_id').eq('company_id', g.company_id).in('user_id', g.leader_user_ids)
      : Promise.resolve({ data: [] as { user_id: string }[] }),
    g.worker_ids.length
      ? supabase.from('attendance_workers').select('id').eq('company_id', g.company_id).in('id', g.worker_ids)
      : Promise.resolve({ data: [] as { id: string }[] }),
  ])
  const okLeaders = new Set((members ?? []).map(m => m.user_id as string))
  const okWorkers = new Set((workers ?? []).map(w => w.id as string))
  if (g.leader_user_ids.some(id => !okLeaders.has(id))) return jsonError(400, 'Brygadzista spoza firmy')
  if (g.worker_ids.some(id => !okWorkers.has(id))) return jsonError(400, TT.errWorker)

  const row = {
    company_id: g.company_id,
    name: g.name,
    leader_user_ids: [...new Set(g.leader_user_ids)],
    worker_ids: [...new Set(g.worker_ids)],
    active: g.active,
    updated_at: new Date().toISOString(),
  }
  const res = g.id
    ? await supabase
        .from('hr_work_groups')
        .update(row)
        .eq('id', g.id)
        .eq('company_id', g.company_id)
        .select('*')
        .maybeSingle()
    : await supabase
        .from('hr_work_groups')
        .insert({ ...row, created_by: auth.access.user.id })
        .select('*')
        .single()
  if (res.error) return jsonError(/does not exist|schema cache/i.test(res.error.message) ? 503 : 500, TT.errDb)
  if (!res.data) return jsonError(404, 'Nie znaleziono grupy')
  return NextResponse.json({ group: res.data })
}

export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const id = sp.get('id')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  if (!id) return jsonError(400, 'Brak grupy')
  const { error } = await createServiceRoleClient()
    .from('hr_work_groups')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId!)
  if (error) return jsonError(safeErrorStatus(error.message), 'Nie udało się usunąć grupy')
  return NextResponse.json({ ok: true })
}
