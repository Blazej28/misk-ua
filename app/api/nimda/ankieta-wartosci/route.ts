import { apiError } from '@/lib/http/api-errors'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { buildSurveyStats, proposalsOf, type SurveyRow } from '@/lib/value-survey/core'
import { groupProposals } from '@/lib/value-survey/ai-groups'
import { SURVEY_TEXTS } from '@/lib/value-survey/texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const NO_STORE = { 'Cache-Control': 'no-store' }
const COLS =
  'user_id, company_id, mode, active_seconds, first_shown_at, dismiss_count, completed_at, overall_score, module_scores, valuable_features, valuable_other, price_app, price_with_accounting, currency, missing, dream_feature, industry_key'

async function loadRows() {
  const { data, error } = await allRows(createServiceRoleClient().from('value_survey').select(COLS), { key: 'user_id' })
  if (error) throw new Error(error.message)
  return (data ?? []) as (SurveyRow & { company_id: string | null })[]
}

/** GET /api/nimda/ankieta-wartosci – MISK-006: statystyki ankiety, ostatnie grupy AI i lista odpowiedzi (superadmin). */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    const supabase = createServiceRoleClient()
    const rows = await loadRows()
    const stats = buildSurveyStats(rows, SURVEY_TEXTS.currency)
    const { data: g } = await supabase
      .from('value_survey_ai_groups')
      .select('created_at, answers_count, groups, model')
      .order('id', { ascending: false })
      .limit(1)
    const done = rows
      .filter(r => r.completed_at)
      .sort((x, y) => String(y.completed_at).localeCompare(String(x.completed_at)))
    const ids = [...new Set(done.map(r => r.company_id).filter(Boolean))] as string[]
    const { data: cos } = ids.length ? await supabase.from('companies').select('id, name').in('id', ids) : { data: [] }
    const names = new Map(((cos ?? []) as { id: string; name: string }[]).map(c => [c.id, c.name]))
    return NextResponse.json(
      {
        success: true,
        stats,
        proposals: proposalsOf(rows).length,
        groups: g?.[0] ?? null,
        answers: done
          .slice(0, 200)
          .map(r => ({ ...r, company_name: r.company_id ? (names.get(r.company_id) ?? null) : null })),
      },
      { headers: NO_STORE },
    )
  } catch (e) {
    return NextResponse.json({ success: false, error: safeErrorText(e) }, { status: 500, headers: NO_STORE })
  }
}

/** POST /api/nimda/ankieta-wartosci { action: 'group' } – AI grupuje podobne propozycje (pytania 6 i 7) i zapisuje ranking. */
export async function POST(request: Request) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const body = (await request.json().catch(() => null)) as { action?: string } | null
  if (body?.action !== 'group') return apiError(400, 'unknown_action')
  try {
    const proposals = proposalsOf(await loadRows())
    const { groups, model } = await groupProposals(proposals)
    const row = { answers_count: proposals.length, groups, model }
    const { error } = await createServiceRoleClient().from('value_survey_ai_groups').insert(row)
    if (error) throw new Error(error.message)
    return NextResponse.json(
      { success: true, groups: { ...row, created_at: new Date().toISOString() } },
      { headers: NO_STORE },
    )
  } catch (e) {
    return NextResponse.json({ success: false, error: safeErrorText(e) }, { status: 500, headers: NO_STORE })
  }
}
