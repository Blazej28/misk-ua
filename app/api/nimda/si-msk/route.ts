import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { deliverAdminReply } from '@/lib/si-msk/escalation'
import { learningStats } from '@/lib/si-msk/accountant-core'
import { voiceStats } from '@/lib/whatsapp/voice'

export const dynamic = 'force-dynamic'

type Filter = 'questions' | 'accountant' | 'late_down' | 'replied' | 'issues' | 'down' | 'up' | 'commented' | 'flagged' | 'archived' | 'all'

/**
 * GET /api/nimda/si-msk?filter=questions|replied|issues|down|up|commented|flagged|archived|all&days=30&q=
 * Statystyki MiSKI i lista odpowiedzi do wyszukiwania błędów (tylko superadmin).
 * POST { id, reply, remember?: 'all' | 'company' } – odpowiedź administracji na pytanie, którego MiSKA nie znała; wraca do użytkownika.
 *   remember zapisuje pytanie i odpowiedź w bazie wiedzy MiSKI (dla wszystkich firm albo tylko tej firmy).
 * POST { id, remember, reply? } przy pytaniu już odpowiedzianym – tylko zapamiętanie (bez ponownej wysyłki).
 * PATCH { id, reviewed: boolean } – archiwum (rozpatrzone; zostaje w statystykach) albo przywrócenie.
 * DELETE ?id= – trwałe usunięcie wpisu (znika też ze statystyk).
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(365, Math.max(1, Number(sp.get('days')) || 30))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const filter = (sp.get('filter') as Filter) || 'questions'
  const supabase = createServiceRoleClient()

  const { data: all, error } = await supabase
    .from('ai_assistant_answers')
    .select('flagged, flag_reason, rating, rating_source, comment, reviewed_at, escalated_at, admin_replied_at, forwarded_at, accountant_replied_at, proposal_verdict, topic')
    .gte('created_at', since)
    .limit(20000)
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return jsonError(503, 'Brak tabeli ocen MiSKI (migracja 036)')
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
    open_questions: rows.filter(r => r.escalated_at && !r.admin_replied_at && !r.reviewed_at).length,
    replied: rows.filter(r => r.admin_replied_at).length,
    archived: rows.filter(r => r.reviewed_at).length,
    // Nauka MiSKI: odpowiedziane, nieodpowiedziane, przekazane księgowej, ocena propozycji, późne zgłoszenia błędów, tematy
    ...learningStats(rows),
  }

  // Wiadomości głosowe z WhatsAppa (przepisane na tekst) i koszt transkrypcji w tokenach
  const { data: voiceRows } = await supabase
    .from('whatsapp_messages')
    .select('raw_payload')
    .eq('direction', 'incoming')
    .eq('raw_payload->>voice', 'true')
    .gte('created_at', since)
    .limit(20000)
  Object.assign(stats, voiceStats((voiceRows ?? []).map(r => r.raw_payload as Parameters<typeof voiceStats>[0][number])))

  let q = supabase
    .from('ai_assistant_answers')
    .select('id, company_id, user_id, role, question, answer, flagged, flag_reason, flag_detail, rating, rating_source, comment, rated_at, reviewed_at, created_at, channel, escalated_at, admin_reply, admin_replied_at, reply_delivery, topic, proposal, forwarded_at, accountant_reply, accountant_replied_at, proposal_verdict, companies:company_id (name), users:user_id (name, email)')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(200)
  if (filter === 'questions') q = q.not('escalated_at', 'is', null).is('admin_replied_at', null).is('reviewed_at', null)
  if (filter === 'accountant') q = q.not('forwarded_at', 'is', null)
  if (filter === 'late_down') q = q.eq('rating', -1).eq('rating_source', 'whatsapp_late')
  if (filter === 'replied') q = q.not('admin_replied_at', 'is', null)
  if (filter === 'archived') q = q.not('reviewed_at', 'is', null)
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

export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => null)
  const id = typeof body?.id === 'string' ? body.id : ''
  const reply = typeof body?.reply === 'string' ? body.reply.trim() : ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const remember = body?.remember === 'all' || body?.remember === 'company' ? (body.remember as 'all' | 'company') : null
  const rememberOnly = body?.remember_only === true
  if (!rememberOnly && reply.length < 2) return jsonError(400, 'Wpisz odpowiedź')
  if (reply.length > 4000) return jsonError(400, 'Odpowiedź może mieć najwyżej 4000 znaków')
  const supabase = createServiceRoleClient()
  const { data: row, error } = await supabase
    .from('ai_assistant_answers')
    .select('id, company_id, user_id, question, channel, phone, admin_reply')
    .eq('id', id)
    .maybeSingle()
  if (error) return jsonError(500, 'Błąd bazy')
  if (!row) return jsonError(404, 'Nie ma takiego pytania')

  const rememberIt = async (answer: string): Promise<boolean> => {
    if (!remember) return false
    const { error: kErr } = await supabase.from('miska_knowledge').insert({
      question: String(row.question ?? '').slice(0, 1000),
      answer: answer.slice(0, 4000),
      company_id: remember === 'company' ? row.company_id : null,
      source_answer_id: row.id,
      created_by: g.user.id,
    })
    if (kErr) console.error('[nimda/si-msk] wiedza:', kErr.message)
    return !kErr
  }

  if (rememberOnly) {
    const answer = reply || String(row.admin_reply ?? '')
    if (!remember || answer.length < 2) return jsonError(400, 'Brak odpowiedzi do zapamiętania')
    const remembered = await rememberIt(answer)
    if (!remembered) return jsonError(500, 'Nie udało się zapamiętać (migracja 104?)')
    return NextResponse.json({ success: true, remembered })
  }

  const delivery = await deliverAdminReply(row, reply)
  const now = new Date().toISOString()
  const { error: upErr } = await supabase
    .from('ai_assistant_answers')
    .update({ admin_reply: reply, admin_replied_at: now, admin_replied_by: g.user.id, reply_delivery: delivery, reviewed_at: now })
    .eq('id', id)
  if (upErr) return jsonError(500, 'Odpowiedź wysłana, ale nie udało się jej zapisać w panelu')
  const remembered = await rememberIt(reply)
  return NextResponse.json({ success: true, delivery, remembered })
}

export async function DELETE(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const { error } = await createServiceRoleClient().from('ai_assistant_answers').delete().eq('id', id)
  if (error) return jsonError(500, 'Nie udało się usunąć')
  return NextResponse.json({ success: true })
}
