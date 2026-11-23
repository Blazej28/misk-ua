import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

type Filter = 'issues' | 'down' | 'up' | 'commented' | 'flagged' | 'all'

/**
 * GET /api/nimda/si-msk?filter=issues|down|up|commented|flagged|all&days=30&q=
 * Statystyki SI MSK i lista odpowiedzi do wyszukiwania błędów (tylko superadmin).
 * PATCH { id, reviewed: boolean } – oznaczenie zgłoszenia jako sprawdzone.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(365, Math.max(1, Number(sp.get('days')) || 30))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const filter = (sp.get('filter') as Filter) || 'issues'
  const supabase = createServiceRoleClient()

  const { data: all, error } = await supabase
    .from('ai_assistant_answers')
    .select('flagged, flag_reason, rating, comment, reviewed_at')
    .gte('created_at', since)
    .limit(20000)
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return jsonError(503, 'Brak tabeli ocen SI MSK (migracja 036)')
    return jsonError(500, 'Błąd bazy')
  }
  const rows = all ?? []
  const isIssue = (r: (typeof rows)[number]) => (r.flagged || r.rating === -1 || !!r.comment) && !r.reviewed_at
  const stats = {
    total: rows.length,
    up: rows.filter(r => r.rating === 1).length,
    down: rows.filter(r => r.rating === -1).length,
    rated: rows.filter(r => r.rating !== null).length,
    commented: rows.filter(r => !!r.comment).length,
    no_data: rows.filter(r => r.flag_reason === 'no_data').length,
    unknown: rows.filter(r => r.flag_reason === 'unknown').length,
    error: rows.filter(r => r.flag_reason === 'error').length,
    open_issues: rows.filter(isIssue).length,
  }

  let q = supabase
    .from('ai_assistant_answers')
    .select('id, company_id, user_id, role, question, answer, flagged, flag_reason, flag_detail, rating, comment, rated_at, reviewed_at, created_at, companies:company_id (name), users:user_id (name, email)')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(200)
  if (filter === 'issues') q = q.is('reviewed_at', null).or('flagged.eq.true,rating.eq.-1,comment.not.is.null')
  if (filter === 'down') q = q.eq('rating', -1)
  if (filter === 'up') q = q.eq('rating', 1)
  if (filter === 'commented') q = q.not('comment', 'is', null)
  if (filter === 'flagged') q = q.eq('flagged', true)
  const text = sp.get('q')?.trim()
  if (text) {
    const safe = text.replace(/[%,()*]/g, ' ').slice(0, 100)
    q = q.or(`question.ilike.%${safe}%,answer.ilike.%${safe}%,comment.ilike.%${safe}%`)
  }
  const { data: items, error: listErr } = await q
  if (listErr) return jsonError(500, 'Błąd bazy')
  return NextResponse.json({ success: true, stats, items: items ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => null)
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('ai_assistant_answers')
    .update({ reviewed_at: body?.reviewed === false ? null : new Date().toISOString() })
    .eq('id', id)
  if (error) return jsonError(500, 'Nie udało się zapisać')
  return NextResponse.json({ success: true })
}
