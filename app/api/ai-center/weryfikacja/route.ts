import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { aiCenterLimits, answersOr, seesAnswer } from '@/lib/ai-center/access'
import { deliverAccountantReply } from '@/lib/si-msk/accountant'
import { HIDDEN_TOPICS } from '@/lib/si-msk/accountant-core'
import { cleanReview, isCategory, isStatus, reviewBlocker } from '@/lib/si-msk/answer-quality-core'
import { AQ_ERRORS } from '@/lib/si-msk/answer-quality-texts'

export const dynamic = 'force-dynamic'

const SELECT =
  'id, company_id, user_id, question, answer, created_at, channel, phone, topic, category, answer_source, verification_status, verified_at, corrected_answer, error_reason, error_note, knowledge_state, companies:company_id (name), users:user_id (name)'

const quote = (ids: string[]) => `(${ids.map(c => `"${c.replace(/"/g, '')}"`).join(',')})`

/**
 * Centrum AI → „Weryfikacja odpowiedzi MiSKi” (księgowa w swoich firmach, superadmin wszędzie).
 * GET ?status=pending|correct|partial|incorrect|forwarded|all&company_id=&category=&source=code|model&days=30
 *   – lista odpowiedzi do oceny i liczby w zakładkach. Księgowa nie widzi spraw o obsłudze programu i pogaduszek.
 * POST { id, status: correct|partial|incorrect, corrected_answer?, error_reason?, error_note?, propose_knowledge?, send_to_client? }
 *   – ocena odpowiedzi, wpis do historii korekt, opcjonalnie poprawka do klienta i propozycja do bazy wiedzy
 *   (propozycja czeka na superadmina – MiSKa jej nie używa, dopóki nie zostanie sprawdzona i opublikowana).
 */
export async function GET(request: NextRequest) {
  const g = await requireAccountantPanel()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const status = sp.get('status') ?? 'pending'
  const companyId = sp.get('company_id')
  const category = sp.get('category')
  const source = sp.get('source')
  const days = Math.min(730, Math.max(1, Number(sp.get('days')) || 30))
  if (companyId && g.scope && !g.scope.includes(companyId)) return jsonError(403, 'Brak dostępu do tej firmy')
  const companies = companyId ? [companyId] : g.scope ? (g.scope.length ? g.scope : ['__none__']) : null
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const supabase = createServiceRoleClient()
  const isSuper = g.user.role === 'super_admin'

  const limitedTo = answersOr(await aiCenterLimits(g.user.id, g.scope), companies)

  const base = (head = false) => {
    let q = supabase
      .from('ai_assistant_answers')
      .select(head ? 'id' : SELECT, head ? { count: 'exact', head: true } : undefined)
      .gte('created_at', since)
      .not('answer', 'is', null)
    if (companies) q = q.in('company_id', companies)
    if (!isSuper) q = q.or(`topic.is.null,topic.not.in.${quote([...HIDDEN_TOPICS])}`)
    if (limitedTo) q = q.or(limitedTo)
    if (category && isCategory(category)) q = q.eq('category', category)
    if (source === 'code' || source === 'model') q = q.eq('answer_source', source)
    return q
  }

  let list = base().order('created_at', { ascending: false }).limit(100)
  if (isStatus(status)) list = list.eq('verification_status', status)
  const TABS = ['pending', 'correct', 'partial', 'incorrect', 'forwarded'] as const
  const [items, ...counts] = await Promise.all([
    list,
    base(true),
    ...TABS.map(t => base(true).eq('verification_status', t)),
  ])
  const failed = [items, ...counts].find(r => r.error)?.error
  if (failed) {
    if (failed.code === '42703' || failed.code === 'PGRST204') return jsonError(503, AQ_ERRORS.noMigration)
    return jsonError(500, AQ_ERRORS.db)
  }
  await noteSuperAdminReads(
    g.user,
    ((items.data ?? []) as unknown as { company_id: string | null }[]).map(r => r.company_id),
    'miska',
  )
  const tabs: Record<string, number> = { all: counts[0].count ?? 0 }
  TABS.forEach((t, i) => (tabs[t] = counts[i + 1].count ?? 0))
  return NextResponse.json(
    { success: true, items: items.data ?? [], tabs },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const g = await requireAccountantPanel({ write: true })
  if (g.error) return g.error
  const body = await request.json().catch(() => null)
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, AQ_ERRORS.notFound)
  const parsed = cleanReview(body)
  if ('error' in parsed) return jsonError(400, parsed.error)

  const supabase = createServiceRoleClient()
  const { data: row, error } = await supabase
    .from('ai_assistant_answers')
    .select('id, company_id, user_id, question, answer, phone, topic, category, verification_status')
    .eq('id', id)
    .maybeSingle()
  if (error)
    return jsonError(error.code === '42703' ? 503 : 500, error.code === '42703' ? AQ_ERRORS.noMigration : AQ_ERRORS.db)
  const isSuper = g.user.role === 'super_admin'
  if (
    !row ||
    (g.scope && !g.scope.includes(row.company_id)) ||
    (!isSuper && (HIDDEN_TOPICS as readonly string[]).includes(row.topic ?? '')) ||
    !seesAnswer(await aiCenterLimits(g.user.id, g.scope && [String(row.company_id)]), { ...row, forwarded_at: null })
  ) {
    return jsonError(404, AQ_ERRORS.notFound)
  }
  const blocked = reviewBlocker(row)
  if (blocked) return jsonError(409, blocked)

  const now = new Date().toISOString()
  const finalAnswer = parsed.corrected_answer ?? (parsed.status === 'correct' ? row.answer : null)
  let knowledgeState: string | null | undefined = undefined
  if (parsed.propose_knowledge && finalAnswer) {
    // Propozycja do bazy wiedzy: nieaktywna, czeka na anonimizację i publikację przez superadmina
    const { error: kErr } = await supabase.from('miska_knowledge').insert({
      question: String(row.question).slice(0, 1000),
      answer: String(finalAnswer).slice(0, 4000),
      company_id: row.company_id,
      source_answer_id: row.id,
      active: false,
      status: 'proposed',
      anonymized: false,
      created_by: g.user.id,
      proposed_by: g.user.id,
      proposed_at: now,
    })
    if (kErr) console.error('[ai-center/weryfikacja] propozycja wiedzy:', kErr.code)
    else knowledgeState = 'proposed'
  }

  const { error: upErr } = await supabase
    .from('ai_assistant_answers')
    .update({
      verification_status: parsed.status,
      verified_at: now,
      verified_by: g.user.id,
      corrected_answer: parsed.corrected_answer,
      error_reason: parsed.error_reason,
      error_note: parsed.error_note,
      ...(knowledgeState ? { knowledge_state: knowledgeState } : {}),
    })
    .eq('id', id)
  if (upErr)
    return jsonError(upErr.code === '42703' ? 503 : 500, upErr.code === '42703' ? AQ_ERRORS.noMigration : AQ_ERRORS.db)

  let delivery: Awaited<ReturnType<typeof deliverAccountantReply>> | null = null
  if (parsed.send_to_client && parsed.corrected_answer) {
    delivery = await deliverAccountantReply(
      { id: row.id, company_id: row.company_id, user_id: row.user_id, question: row.question, phone: row.phone },
      parsed.corrected_answer,
    ).catch(() => null)
  }

  const { error: hErr } = await supabase.from('ai_answer_reviews').insert({
    answer_id: row.id,
    company_id: row.company_id,
    category: row.category,
    reviewer_id: g.user.id,
    reviewer_name: g.user.name || g.user.email,
    previous_status: row.verification_status,
    status: parsed.status,
    corrected_answer: parsed.corrected_answer,
    error_reason: parsed.error_reason,
    error_note: parsed.error_note,
    sent_to_client: !!delivery,
    proposed_knowledge: knowledgeState === 'proposed',
  })
  if (hErr) console.error('[ai-center/weryfikacja] historia:', hErr.code)

  return NextResponse.json({ success: true, delivery, knowledge: knowledgeState ?? null })
}
