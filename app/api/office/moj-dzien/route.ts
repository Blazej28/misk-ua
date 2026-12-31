import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { accountantCompanyIds, officeWriteBlocked, requireAccountantPanel } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { myDay } from '@/lib/moj-dzien/server'
import { foreignPeople, officeView } from '@/lib/office/office-rows'
import { officeStaff } from '@/lib/office/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

async function scopeOf(u: { user: { id: string }; scope: string[] | null }) {
  // superadmin (scope = null): tylko firmy, w których sam jest księgową
  return u.scope ?? (await accountantCompanyIds(u.user.id))
}

/** GET /api/office/moj-dzien – zadania na dziś ze wszystkich klientów + zadania dopisane ręcznie. Podatki i ZUS: po terminie i w ciągu 5 dni roboczych. */
export async function GET() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  try {
    const r = await myDay(u.user.id, await scopeOf(u))
    return NextResponse.json({ ...r, me: u.user.id }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

/**
 * POST { action: 'add', title, company_id?, due_date?, assignee_id? } – nowe zadanie
 * POST { action: 'done', id } / { action: 'undo', id } / { action: 'delete', id }
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel({ write: true })
  if (u.error) return u.error
  const blocked = await officeWriteBlocked(u.user)
  if (blocked) return blocked
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const db = createServiceRoleClient()
  const scope = await scopeOf(u)
  const inScope = (id: unknown) => typeof id === 'string' && scope.includes(id)

  if (body.action === 'add') {
    const title = String(body.title ?? '').trim()
    if (!title || title.length > 300) return NextResponse.json({ error: 'Wpisz treść zadania' }, { status: 400 })
    const companyId = body.company_id ? String(body.company_id) : null
    if (companyId && !inScope(companyId)) return apiError(403, 'company_forbidden')
    const due = body.due_date ? String(body.due_date) : null
    if (due && !DATE_RE.test(due)) return NextResponse.json({ error: 'Nieprawidłowy termin' }, { status: 400 })
    const assignee = body.assignee_id ? String(body.assignee_id) : u.user.id
    if (assignee !== u.user.id && !(await officeStaff(scope)).some(s => s.id === assignee))
      return NextResponse.json({ error: 'Ta osoba nie pracuje u klientów biura' }, { status: 400 })
    const { data, error } = await db
      .from('office_tasks')
      .insert({
        title,
        company_id: companyId,
        due_date: due,
        assignee_id: assignee,
        created_by: u.user.id,
      })
      .select('id')
      .single()
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true, id: data.id })
  }

  if (body.action === 'substitute') {
    // Zastępstwo: moich klientów (opiekun na Tablicy statusów) i moje zadania przejmuje osoba z biura na czas od–do
    const to = String(body.to_user_id ?? '')
    const from = String(body.date_from ?? '')
    const until = String(body.date_to ?? '')
    if (!DATE_RE.test(from) || !DATE_RE.test(until) || until < from)
      return NextResponse.json({ error: 'Podaj daty „od” i „do”' }, { status: 400 })
    if (!to || to === u.user.id) return NextResponse.json({ error: 'Wybierz osobę na zastępstwo' }, { status: 400 })
    const staff = await officeStaff(scope)
    if (!staff.some(s => s.id === to))
      return NextResponse.json({ error: 'Ta osoba nie pracuje u klientów biura' }, { status: 400 })
    const { error } = await db.from('office_substitutions').insert({
      from_user_id: u.user.id,
      to_user_id: to,
      date_from: from,
      date_to: until,
      created_by: u.user.id,
    })
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'cancel_substitution') {
    const { data: s } = await db
      .from('office_substitutions')
      .select('id, from_user_id, to_user_id, created_by')
      .eq('id', String(body.id ?? ''))
      .maybeSingle()
    if (!s || ![s.from_user_id, s.to_user_id, s.created_by].includes(u.user.id))
      return NextResponse.json({ error: 'Nie znaleziono zastępstwa' }, { status: 404 })
    const { error } = await db
      .from('office_substitutions')
      .update({ cancelled_at: new Date().toISOString() })
      .eq('id', s.id)
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true })
  }

  if (['done', 'undo', 'delete'].includes(String(body.action))) {
    const id = String(body.id ?? '')
    const { data: t } = await db
      .from('office_tasks')
      .select('id, company_id, assignee_id, created_by')
      .eq('id', id)
      .maybeSingle()
    let can =
      t &&
      (t.assignee_id === u.user.id ||
        t.created_by === u.user.id ||
        // Zadanie przy wspólnym kliencie zmienia tylko biuro, które je dodało
        (t.company_id &&
          inScope(t.company_id) &&
          !(await foreignPeople(await officeView(u.user.id, scope), [t.created_by])).size))
    if (t && !can && t.assignee_id) {
      // Zastępstwo: zadania osoby, którą dziś zastępuję
      const today = todayInCountry()
      const { data: sub } = await db
        .from('office_substitutions')
        .select('id')
        .eq('from_user_id', t.assignee_id)
        .eq('to_user_id', u.user.id)
        .is('cancelled_at', null)
        .lte('date_from', today)
        .gte('date_to', today)
        .limit(1)
      can = !!sub?.length
    }
    if (!can) return NextResponse.json({ error: 'Nie znaleziono zadania' }, { status: 404 })
    const q =
      body.action === 'delete'
        ? db.from('office_tasks').delete().eq('id', id)
        : db
            .from('office_tasks')
            .update(
              body.action === 'done'
                ? { done_at: new Date().toISOString(), done_by: u.user.id }
                : { done_at: null, done_by: null },
            )
            .eq('id', id)
    const { error } = await q
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true })
  }
  return apiError(400, 'unknown_action')
}
