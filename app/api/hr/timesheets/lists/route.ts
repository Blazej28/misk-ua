import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { addEvent, loadGroup, timesheetAccess } from '@/lib/hr/timesheets/server'
import { canDo, normalizeRows, periodRe, sheetTotal, type TimesheetRow } from '@/lib/hr/timesheets/core'
import { saveSchema } from '@/lib/hr/timesheets/schema'
import { TT } from '@/lib/hr/timesheets/texts'

export const dynamic = 'force-dynamic'

/**
 * Listy godzin za miesiąc: grupy widoczne dla osoby (Kadry – wszystkie, brygadzista – swoje), stan list,
 * imiona i nazwiska pracowników grup. Kadry dostają też osoby z Dostępów firmy (wybór brygadzisty)
 * i listy czekające na przyjęcie ze wszystkich miesięcy.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const period = sp.get('period') ?? ''
  const a = await timesheetAccess(companyId)
  if (a.error) return a.error
  if (!periodRe.test(period)) return apiError(400, 'invalid_month')
  const supabase = createServiceRoleClient()

  let gq = supabase
    .from('hr_work_groups')
    .select('id, name, leader_user_ids, worker_ids, active')
    .eq('company_id', companyId!)
    .order('name')
  if (!a.hr) gq = gq.in('id', a.leaderGroupIds).eq('active', true)
  const { data: groups, error: gErr } = await gq
  if (gErr) return jsonError(503, TT.errDb)
  const groupIds = (groups ?? []).map(g => g.id as string)

  const [{ data: sheets }, workersRes, membersRes, pendingRes] = await Promise.all([
    groupIds.length
      ? supabase
          .from('hr_timesheets')
          .select('id, group_id, status, rows, submitted_name, submitted_at, accepted_at, return_note, updated_at')
          .eq('company_id', companyId!)
          .eq('period', period)
          .in('group_id', groupIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    (() => {
      let q = supabase
        .from('attendance_workers')
        .select('id, first_name, last_name, position, active')
        .eq('company_id', companyId!)
        .is('archived_at', null)
        .order('last_name')
        .order('first_name')
      if (!a.hr) {
        const ids = [...new Set((groups ?? []).flatMap(g => (g.worker_ids as string[]) ?? []))]
        q = q.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
      }
      return q
    })(),
    a.hr
      ? supabase.from('company_users').select('user_id, role, users:user_id (name, email)').eq('company_id', companyId!)
      : Promise.resolve({ data: [] as unknown[] }),
    a.hr
      ? supabase
          .from('hr_timesheets')
          .select('id, group_id, period, submitted_name, submitted_at')
          .eq('company_id', companyId!)
          .eq('status', 'submitted')
          .order('submitted_at')
      : Promise.resolve({ data: [] as unknown[] }),
  ])

  const members = (
    (membersRes.data ?? []) as unknown as {
      user_id: string
      role: string
      users: { name: string | null; email: string | null } | null
    }[]
  ).map(m => ({ id: m.user_id, role: m.role, name: m.users?.name || m.users?.email || m.user_id }))
  const uniqueMembers = [...new Map(members.map(m => [m.id, m])).values()].sort((x, y) =>
    x.name.localeCompare(y.name, TT.locale),
  )

  return NextResponse.json({
    hr: a.hr,
    me: a.access.user.id,
    groups: groups ?? [],
    sheets: (sheets ?? []).map(s => ({
      ...s,
      total: sheetTotal((s.rows as TimesheetRow[]) ?? []),
      rows: undefined,
    })),
    workers: workersRes.data ?? [],
    members: uniqueMembers,
    pending: pendingRes.data ?? [],
  })
}

/** Zapis szkicu listy (brygadzista grupy albo Kadry), tylko gdy lista nie jest wysłana ani przyjęta. */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const parsed = saveSchema.safeParse(body)
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane')
  const m = parsed.data
  const a = await timesheetAccess(m.company_id, { write: true })
  if (a.error) return a.error
  const group = await loadGroup(m.company_id, m.group_id)
  if (!group) return jsonError(404, 'Nie znaleziono grupy')
  const leader = a.leaderGroupIds.includes(group.id)
  if (!leader && !a.hr) return jsonError(403, TT.errNoAccess)
  const allowed = new Set(group.worker_ids)
  if (m.rows.some(r => !allowed.has(r.worker_id))) return jsonError(400, TT.errWorker)

  const supabase = createServiceRoleClient()
  const { data: existing } = await supabase
    .from('hr_timesheets')
    .select('id, status')
    .eq('group_id', group.id)
    .eq('period', m.period)
    .maybeSingle()
  if (!canDo('save', (existing?.status as 'draft') ?? null, { leader, hr: a.hr })) return jsonError(409, TT.errLocked)

  const row = {
    company_id: m.company_id,
    group_id: group.id,
    period: m.period,
    rows: normalizeRows(m.period, m.rows),
    note: m.note ?? null,
    updated_at: new Date().toISOString(),
  }
  const res = existing
    ? await supabase.from('hr_timesheets').update(row).eq('id', existing.id).select('*').single()
    : await supabase
        .from('hr_timesheets')
        .insert({ ...row, status: 'draft', created_by: a.access.user.id })
        .select('*')
        .single()
  if (res.error) return jsonError(500, 'Nie udało się zapisać listy')
  // Historia: pierwszy zapis listy (kolejne poprawki szkicu nie zaśmiecają historii)
  if (!existing)
    await addEvent({ timesheetId: res.data.id, companyId: m.company_id, action: 'saved', user: a.access.user })
  return NextResponse.json({ sheet: res.data })
}
