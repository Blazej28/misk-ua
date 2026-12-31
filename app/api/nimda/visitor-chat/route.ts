import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

const LEAD_STATUSES = ['new', 'contacted', 'closed'] as const

/**
 * GET /api/nimda/visitor-chat?days=30 – czat MiSKa dla gości strony (tylko superadmin):
 *   statystyki, kontakty (leady), raport pytań bez odpowiedzi (pogrupowane) i ostatnie rozmowy.
 * PATCH { leadId, status?, note? } – obsługa kontaktu; { questionNorm, reviewed } – pytanie bez odpowiedzi sprawdzone.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const days = Math.min(365, Math.max(1, Number(request.nextUrl.searchParams.get('days')) || 30))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const supabase = createServiceRoleClient()

  const [msgs, leads] = await Promise.all([
    allRows(
      supabase
        .from('visitor_chat_messages')
        .select(
          'id, session_id, page, question, question_norm, answer, sources, answered, error, reviewed_at, input_tokens, output_tokens, created_at',
        )
        .gte('created_at', since)
        .order('created_at', { ascending: false }),
    ),
    supabase
      .from('visitor_leads')
      .select('id, session_id, name, email, phone, message, page, after_hours, status, note, notified, created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500),
  ])
  if (msgs.error || leads.error) {
    const code = msgs.error?.code ?? leads.error?.code
    if (code === 'PGRST205' || code === '42P01')
      return jsonError(
        503,
        'Czat na stronie nie jest jeszcze włączony: w bazie brakuje tabel czatu dla gości. Wklej w Supabase SQL z pliku 065-czat-odwiedzajacych.sql.',
      )
    return apiError(500, 'database')
  }
  const rows = msgs.data ?? []

  // raport: pytania bez odpowiedzi (albo z błędem), pogrupowane po treści znormalizowanej
  const groups = new Map<string, { norm: string; question: string; count: number; last: string; reviewed: boolean }>()
  for (const r of rows) {
    if (r.answered && !r.error) continue
    if (r.answer === null && !r.error) continue // jeszcze bez odpowiedzi (trwa) albo przerwane
    const key = r.question_norm || r.question
    const gr = groups.get(key)
    if (gr) {
      gr.count++
      gr.reviewed = gr.reviewed && !!r.reviewed_at
    } else groups.set(key, { norm: key, question: r.question, count: 1, last: r.created_at, reviewed: !!r.reviewed_at })
  }
  const unanswered = [...groups.values()].sort(
    (a, b) => Number(a.reviewed) - Number(b.reviewed) || b.count - a.count || b.last.localeCompare(a.last),
  )

  // rozmowy: ostatnie sesje z pytaniami
  const sessions = new Map<string, { session_id: string; page: string | null; started: string; items: typeof rows }>()
  for (const r of rows) {
    const s = sessions.get(r.session_id)
    if (s) {
      s.items.push(r)
      s.started = r.created_at
    } else sessions.set(r.session_id, { session_id: r.session_id, page: r.page, started: r.created_at, items: [r] })
  }
  const conversations = [...sessions.values()].slice(0, 60).map(s => ({ ...s, items: s.items.reverse() }))
  const leadSessions = new Set((leads.data ?? []).map(l => l.session_id).filter(Boolean))

  const stats = {
    questions: rows.length,
    sessions: sessions.size,
    unanswered: rows.filter(r => !r.answered && r.answer !== null).length,
    errors: rows.filter(r => !!r.error).length,
    leads: (leads.data ?? []).length,
    newLeads: (leads.data ?? []).filter(l => l.status === 'new').length,
    tokens: rows.reduce((n, r) => n + (r.input_tokens ?? 0) + (r.output_tokens ?? 0), 0),
  }

  return NextResponse.json(
    {
      success: true,
      stats,
      leads: leads.data ?? [],
      unanswered,
      conversations: conversations.map(c => ({ ...c, hasLead: leadSessions.has(c.session_id) })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function PATCH(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => null)
  const supabase = createServiceRoleClient()

  if (typeof body?.leadId === 'string') {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (body.status !== undefined) {
      if (!(LEAD_STATUSES as readonly string[]).includes(body.status)) return jsonError(400, 'Nieprawidłowy status')
      patch.status = body.status
    }
    if (body.note !== undefined) patch.note = typeof body.note === 'string' ? body.note.slice(0, 2000) || null : null
    const { error } = await supabase.from('visitor_leads').update(patch).eq('id', body.leadId)
    if (error) return apiError(500, 'save_failed')
    return NextResponse.json({ success: true })
  }

  if (typeof body?.questionNorm === 'string') {
    const { error } = await supabase
      .from('visitor_chat_messages')
      .update({ reviewed_at: body.reviewed === false ? null : new Date().toISOString() })
      .eq('question_norm', body.questionNorm)
      .or('answered.eq.false,error.not.is.null')
    if (error) return apiError(500, 'save_failed')
    return NextResponse.json({ success: true })
  }

  return jsonError(400, 'Brak danych')
}
