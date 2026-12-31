import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { journal, moveToCosts, siteDbError, undoCosts } from '@/lib/site-workers/service'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** GET /api/site-workers/entries?company_id=…&project_id=…|unassigned=1[&from&to] — dziennik budowy. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers')
  if (g.error) return g.error
  const projectId = sp.get('unassigned') === '1' ? null : sp.get('project_id')
  if (sp.get('unassigned') !== '1' && !projectId)
    return NextResponse.json({ error: 'Brak project_id' }, { status: 400 })
  if (projectId) {
    const supabase = createServiceRoleClient()
    const { data: p } = await supabase
      .from('projects')
      .select('id')
      .eq('id', projectId)
      .eq('company_id', companyId!)
      .maybeSingle()
    if (!p) return apiError(404, 'project_not_found')
  }
  try {
    const from = sp.get('from')
    const to = sp.get('to')
    const entries = await journal(companyId!, projectId, {
      from: from && DATE.test(from) ? from : undefined,
      to: to && DATE.test(to) ? to : undefined,
    })
    return NextResponse.json({ entries })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

const STATUS_FOR: Record<string, string> = {
  approve: 'approved',
  reject: 'rejected',
  resolve: 'resolved',
  reopen: 'new',
}

/**
 * PATCH /api/site-workers/entries — body { company_id, ids, action, project_id?, hours?, description?, work_date? }
 * action: approve | reject | resolve | reopen | to_costs | undo_costs | set_project | edit
 */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers', true)
  if (g.error) return g.error
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 1000) : []
  if (!ids.length) return NextResponse.json({ error: 'Wybierz wpisy' }, { status: 400 })
  const action = String(body.action ?? '')
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  try {
    if (action === 'to_costs') return NextResponse.json(await moveToCosts(companyId!, ids, g.user.id))
    if (action === 'undo_costs') {
      await undoCosts(companyId!, ids)
      return NextResponse.json({ ok: true })
    }
    if (action in STATUS_FOR) {
      // Wpis już w kosztach zmienia status tylko przez „Cofnij z kosztów”
      const { error } = await supabase
        .from('site_work_entries')
        .update({ status: STATUS_FOR[action], updated_at: now })
        .eq('company_id', companyId!)
        .in('id', ids)
        .neq('status', 'in_costs')
      if (error) throw new Error(siteDbError(error.message))
      return NextResponse.json({ ok: true })
    }
    if (action === 'set_project') {
      let projectId: string | null = null
      if (typeof body.project_id === 'string' && body.project_id) {
        const { data: p } = await supabase
          .from('projects')
          .select('id')
          .eq('id', body.project_id)
          .eq('company_id', companyId!)
          .maybeSingle()
        if (!p) return NextResponse.json({ error: 'Nie znaleziono budowy' }, { status: 404 })
        projectId = p.id as string
      }
      const { error } = await supabase
        .from('site_work_entries')
        .update({ project_id: projectId, updated_at: now })
        .eq('company_id', companyId!)
        .in('id', ids)
        .neq('status', 'in_costs')
      if (error) throw new Error(siteDbError(error.message))
      return NextResponse.json({ ok: true })
    }
    if (action === 'edit') {
      if (ids.length !== 1) return NextResponse.json({ error: 'Popraw jeden wpis naraz' }, { status: 400 })
      const patch: Record<string, unknown> = { updated_at: now }
      if ('hours' in body) {
        const h = body.hours === null || body.hours === '' ? null : Number(String(body.hours).replace(',', '.'))
        if (h !== null && !(h > 0 && h <= 24))
          return NextResponse.json({ error: 'Godziny: od 0 do 24' }, { status: 400 })
        patch.hours = h === null ? null : Math.round(h * 100) / 100
      }
      if ('description' in body)
        patch.description =
          typeof body.description === 'string' && body.description.trim() ? body.description.trim().slice(0, 500) : null
      if ('work_date' in body) {
        if (typeof body.work_date !== 'string' || !DATE.test(body.work_date))
          return NextResponse.json({ error: 'Niepoprawna data' }, { status: 400 })
        patch.work_date = body.work_date
      }
      if ('amount' in body) {
        const a = body.amount === null || body.amount === '' ? null : Number(String(body.amount).replace(',', '.'))
        if (a !== null && !Number.isFinite(a)) return NextResponse.json({ error: 'Niepoprawna kwota' }, { status: 400 })
        patch.amount = a
      }
      const { error } = await supabase
        .from('site_work_entries')
        .update(patch)
        .eq('company_id', companyId!)
        .eq('id', ids[0])
        .neq('status', 'in_costs')
      if (error) throw new Error(siteDbError(error.message))
      return NextResponse.json({ ok: true })
    }
    return apiError(400, 'unknown_action')
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
