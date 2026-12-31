import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { aiCenterLimits, answersOr } from '@/lib/ai-center/access'
import { HIDDEN_TOPICS } from '@/lib/si-msk/accountant-core'
import { bucketFor, isCategory, qualityStats, type QualityRow } from '@/lib/si-msk/answer-quality-core'
import { AQ_ERRORS } from '@/lib/si-msk/answer-quality-texts'
import { learningStats, type LearningEvent, type LearningStats } from '@/lib/invoicing/supplier-rules'

export const dynamic = 'force-dynamic'

const PAGE = 1000
const quote = (ids: string[]) => `(${ids.map(c => `"${c.replace(/"/g, '')}"`).join(',')})`

/**
 * GET /api/ai-center/skutecznosc?days=30&company_id=&category=&source=code|model
 * Skuteczność odpowiedzi MiSKi: liczby, procenty (poprawne tylko ze zweryfikowanych), najczęstsze błędy,
 * kategorie, źródło (kod/model), zmiany w czasie i historia korekt.
 * Superadmin – wszystkie firmy (panel /nimda/skutecznosc-miski); księgowa – tylko swoje firmy, bez spraw ukrytych przed księgową.
 */
export async function GET(request: NextRequest) {
  const g = await requireAccountantPanel()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(730, Math.max(1, Number(sp.get('days')) || 30))
  const companyId = sp.get('company_id')
  const category = sp.get('category')
  const source = sp.get('source')
  if (companyId && g.scope && !g.scope.includes(companyId)) return jsonError(403, 'Brak dostępu do tej firmy')
  const companies = companyId ? [companyId] : g.scope ? (g.scope.length ? g.scope : ['__none__']) : null
  const isSuper = g.user.role === 'super_admin'
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const supabase = createServiceRoleClient()

  const page = (from: number) => {
    let q = supabase
      .from('ai_assistant_answers')
      .select('created_at, company_id, category, answer_source, verification_status, error_reason, answer')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (companies) q = q.in('company_id', companies)
    if (!isSuper) q = q.or(`topic.is.null,topic.not.in.${quote([...HIDDEN_TOPICS])}`)
    if (category && isCategory(category)) q = q.eq('category', category)
    if (source === 'code' || source === 'model') q = q.eq('answer_source', source)
    return q
  }
  // Strony po 1000 (limit PostgREST), najwyżej 50 000 odpowiedzi w okresie
  const rows: QualityRow[] = []
  for (let from = 0; from < 50_000; from += PAGE) {
    const { data, error } = await page(from)
    if (error) {
      if (error.code === '42703' || error.code === 'PGRST204') return jsonError(503, AQ_ERRORS.noMigration)
      return jsonError(500, AQ_ERRORS.db)
    }
    rows.push(...((data ?? []) as QualityRow[]))
    if ((data ?? []).length < PAGE) break
  }
  const stats = qualityStats(rows, bucketFor(days))

  // Historia korekt: oceny „częściowo” i „niepoprawna” z poprawką i przyczyną
  let h = supabase
    .from('ai_answer_reviews')
    .select(
      'id, created_at, company_id, category, reviewer_name, previous_status, status, corrected_answer, error_reason, error_note, sent_to_client, proposed_knowledge, ai_assistant_answers:answer_id (question, answer, answer_source, topic)',
    )
    .gte('created_at', since)
    .in('status', ['partial', 'incorrect'])
    .order('created_at', { ascending: false })
    .limit(100)
  if (companies) h = h.in('company_id', companies)
  const limitedTo = answersOr(await aiCenterLimits(g.user.id, g.scope), companies)
  if (limitedTo) h = h.or(limitedTo)
  if (category && isCategory(category)) h = h.eq('category', category)
  const hist = await h
  // ai_answer_reviews.company_id nie ma klucza obcego do companies, więc nazwy firm osobnym zapytaniem
  const histIds = [
    ...new Set((hist.data ?? []).map(r => r.company_id as string | null).filter((x): x is string => !!x)),
  ]
  const { data: histComp } = histIds.length
    ? await supabase.from('companies').select('id, name').in('id', histIds)
    : { data: [] }
  const compName = new Map((histComp ?? []).map(c => [c.id as string, c.name as string]))
  if (hist.error) console.error('[ai-center/skutecznosc] historia korekt', hist.error.message)
  await noteSuperAdminReads(g.user, histIds, 'miska')
  type Hist = { ai_assistant_answers: { answer_source: string | null; topic: string | null } | null }
  const history = (hist.data ?? [])
    .map(
      r =>
        ({
          ...r,
          companies: compName.has(r.company_id) ? { name: compName.get(r.company_id) } : null,
        }) as unknown as Hist,
    )
    .filter(
      r =>
        (isSuper || !(HIDDEN_TOPICS as readonly string[]).includes(r.ai_assistant_answers?.topic ?? '')) &&
        (source !== 'code' && source !== 'model' ? true : r.ai_assistant_answers?.answer_source === source),
    )

  // Firmy do filtra: superadmin – firmy z odpowiedziami w okresie; księgowa – jej firmy
  const ids = isSuper
    ? [...new Set(rows.map(r => r.company_id).filter(Boolean) as string[])].slice(0, 500)
    : (g.scope ?? [])
  const { data: comp } = ids.length ? await supabase.from('companies').select('id, name').in('id', ids) : { data: [] }

  // Uczenie z decyzji (kategorie kosztów): propozycje MiSKi (AI / reguła dostawcy) i poprawki ludzi w okresie
  let learning: LearningStats | null = null
  {
    const events: LearningEvent[] = []
    for (let from = 0; from < 50_000; from += PAGE) {
      let q = supabase
        .from('miska_learning_events')
        .select('source, outcome')
        .gte('created_at', since)
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1)
      if (companies) q = q.in('company_id', companies)
      const { data, error } = await q
      if (error) break // przed migracją tabeli nie ma – bez sekcji uczenia
      events.push(...((data ?? []) as LearningEvent[]))
      if ((data ?? []).length < PAGE) {
        learning = learningStats(events)
        break
      }
    }
  }

  let knowledgeProposals = 0
  if (isSuper) {
    const k = await supabase
      .from('miska_knowledge')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'proposed')
    knowledgeProposals = k.count ?? 0
  }

  return NextResponse.json(
    {
      success: true,
      days,
      stats,
      history,
      companies: (comp ?? []).sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''))),
      knowledgeProposals,
      learning,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
