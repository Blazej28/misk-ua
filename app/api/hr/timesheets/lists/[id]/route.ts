import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { addEvent, loadGroup, notifyTimesheet, timesheetAccess } from '@/lib/hr/timesheets/server'
import { canDo, mergeIntoMonth, sheetTotal, type Timesheet, type TimesheetStatus } from '@/lib/hr/timesheets/core'
import { actionSchema } from '@/lib/hr/timesheets/schema'
import type { MonthRow } from '@/lib/hr/attendance/rows'
import { TT } from '@/lib/hr/timesheets/texts'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const periodLabel = (p: string) => {
  const [y, m] = p.split('-').map(Number)
  return `${TT.months[m - 1]} ${y}`
}

async function loadSheet(id: string): Promise<Timesheet | null> {
  const { data } = await createServiceRoleClient().from('hr_timesheets').select('*').eq('id', id).maybeSingle()
  return (data as Timesheet | null) ?? null
}

/** Lista godzin z grupą, pracownikami (imię i nazwisko), historią i nazwą firmy do wydruku. */
export async function GET(_request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  const sheet = await loadSheet(id)
  if (!sheet) return jsonError(404, 'Nie znaleziono listy')
  const a = await timesheetAccess(sheet.company_id)
  if (a.error) return a.error
  const leader = a.leaderGroupIds.includes(sheet.group_id)
  if (!a.hr && !leader) return jsonError(403, TT.errNoAccess)
  const supabase = createServiceRoleClient()
  const group = await loadGroup(sheet.company_id, sheet.group_id)
  const ids = [...new Set([...(group?.worker_ids ?? []), ...sheet.rows.map(r => r.worker_id)])]
  const [{ data: workers }, { data: events }, { data: company }] = await Promise.all([
    supabase
      .from('attendance_workers')
      .select('id, first_name, last_name, position')
      .eq('company_id', sheet.company_id)
      .in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']),
    supabase
      .from('hr_timesheet_events')
      .select('id, action, user_name, note, created_at')
      .eq('timesheet_id', id)
      .order('created_at'),
    supabase.from('companies').select('name, address, city').eq('id', sheet.company_id).maybeSingle(),
  ])
  return NextResponse.json({
    sheet,
    group,
    workers: workers ?? [],
    events: events ?? [],
    company,
    hr: a.hr,
    leader,
  })
}

/** Kroki listy: submit / withdraw (brygadzista), accept / return (Kadry). */
export async function POST(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  const parsed = actionSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane')
  const { action, confirm, name, note } = parsed.data
  const sheet = await loadSheet(id)
  if (!sheet) return jsonError(404, 'Nie znaleziono listy')
  const a = await timesheetAccess(sheet.company_id, { write: true })
  if (a.error) return a.error
  const leader = a.leaderGroupIds.includes(sheet.group_id)
  if (!canDo(action, sheet.status, { leader, hr: a.hr })) {
    return jsonError(
      action === 'accept' || action === 'return' ? (a.hr ? 409 : 403) : 409,
      a.hr || leader ? TT.errState : TT.errHrOnly,
    )
  }
  const user = a.access.user
  const who = (name || user.name || user.email || '').trim()
  const now = new Date().toISOString()
  const supabase = createServiceRoleClient()
  const group = await loadGroup(sheet.company_id, sheet.group_id)
  const groupName = group?.name ?? ''
  const total = sheetTotal(sheet.rows)

  // Zmiana stanu tylko z oczekiwanego (dwie osoby naraz nie przyjmą/zwrócą tej samej listy dwa razy)
  const move = async (patch: Record<string, unknown>) => {
    const { data, error } = await supabase
      .from('hr_timesheets')
      .update({ ...patch, updated_at: now })
      .eq('id', id)
      .eq('status', sheet.status)
      .select('*')
      .maybeSingle()
    if (error) return { error: apiError(500, 'save_failed') }
    if (!data) return { error: jsonError(409, TT.errState) }
    return { data: data as Timesheet }
  }

  if (action === 'submit') {
    if (!confirm) return jsonError(400, TT.errConfirm)
    const r = await move({
      status: 'submitted' as TimesheetStatus,
      submitted_by: user.id,
      submitted_name: who,
      submitted_at: now,
      return_note: null,
    })
    if (r.error) return r.error
    await addEvent({ timesheetId: id, companyId: sheet.company_id, action: 'submitted', user: { ...user, name: who } })
    await notifyTimesheet({
      companyId: sheet.company_id,
      timesheetId: id,
      kind: 'submitted',
      title: TT.notifySubmittedTitle(groupName, periodLabel(sheet.period)),
      body: TT.notifySubmittedBody(who, String(total).replace('.', ',')),
      leaderIds: [],
    })
    return NextResponse.json({ sheet: r.data })
  }

  if (action === 'withdraw') {
    const r = await move({ status: 'draft' as TimesheetStatus })
    if (r.error) return r.error
    await addEvent({ timesheetId: id, companyId: sheet.company_id, action: 'withdrawn', user })
    return NextResponse.json({ sheet: r.data })
  }

  if (action === 'return') {
    if (!note) return jsonError(400, TT.errNote)
    const r = await move({ status: 'returned' as TimesheetStatus, return_note: note })
    if (r.error) return r.error
    await addEvent({ timesheetId: id, companyId: sheet.company_id, action: 'returned', user, note })
    await notifyTimesheet({
      companyId: sheet.company_id,
      timesheetId: id,
      kind: 'returned',
      title: TT.notifyReturnedTitle(groupName, periodLabel(sheet.period)),
      body: note,
      leaderIds: group?.leader_user_ids ?? [],
    })
    return NextResponse.json({ sheet: r.data })
  }

  // accept: najpierw godziny do List obecności (attendance_months), potem stan listy
  const { data: month } = await supabase
    .from('attendance_months')
    .select('id, rows')
    .eq('company_id', sheet.company_id)
    .eq('period', sheet.period)
    .maybeSingle()
  const rows = mergeIntoMonth(((month?.rows as MonthRow[]) ?? []) as MonthRow[], sheet.rows)
  const saved = month
    ? await supabase.from('attendance_months').update({ rows, updated_at: now }).eq('id', month.id)
    : await supabase
        .from('attendance_months')
        .insert({ company_id: sheet.company_id, period: sheet.period, rows, first_number: 1, created_by: user.id })
  if (saved.error) return jsonError(500, 'Nie udało się zapisać godzin w Listach obecności')
  const r = await move({
    status: 'accepted' as TimesheetStatus,
    accepted_by: user.id,
    accepted_name: who,
    accepted_at: now,
  })
  if (r.error) return r.error
  await addEvent({ timesheetId: id, companyId: sheet.company_id, action: 'accepted', user, note: note || null })
  await notifyTimesheet({
    companyId: sheet.company_id,
    timesheetId: id,
    kind: 'accepted',
    title: TT.notifyAcceptedTitle(groupName, periodLabel(sheet.period)),
    body: TT.accepted,
    leaderIds: group?.leader_user_ids ?? [],
  })
  return NextResponse.json({ sheet: r.data })
}
