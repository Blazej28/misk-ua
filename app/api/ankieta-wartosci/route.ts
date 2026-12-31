import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { activityPaths, companyIndustry, surveyParticipant } from '@/lib/value-survey/server'
import {
  clampPingSeconds,
  isSurveyDue,
  parseSurveyAnswers,
  snoozedNextShow,
  usedModules,
  type SurveyState,
} from '@/lib/value-survey/core'
import { SURVEY_TEXTS } from '@/lib/value-survey/texts'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const OFF = () => NextResponse.json({ enabled: false }, { headers: NO_STORE })

interface Row extends SurveyState {
  last_ping_at: string | null
  first_shown_at: string | null
  dismiss_count: number
}

async function load(userId: string): Promise<Row | null> {
  const { data } = await createServiceRoleClient()
    .from('value_survey')
    .select('active_seconds, next_show_seconds, completed_at, last_ping_at, first_shown_at, dismiss_count')
    .eq('user_id', userId)
    .maybeSingle()
  return (data as Row | null) ?? null
}

/**
 * GET /api/ankieta-wartosci?company=<id>
 * MISK-006: czy w tym koncie liczymy aktywny czas (tylko demo / tryb testowy, Właściciel firmy) i czy pokazać ankietę.
 * Zwykłe konto dostaje { enabled: false } i przeglądarka nic nie mierzy.
 */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const p = await surveyParticipant(request.nextUrl.searchParams.get('company'))
  if (!p) return OFF()
  const row = await load(p.userId)
  const due = isSurveyDue(row)
  let extra = {}
  if (due) {
    const [industry, paths] = await Promise.all([companyIndustry(p.companyId), activityPaths(p.userId, p.companyId)])
    extra = { industryKnown: !!industry, usedModules: usedModules(paths) }
  }
  return NextResponse.json(
    {
      enabled: !row?.completed_at,
      completed: !!row?.completed_at,
      due,
      activeSeconds: row?.active_seconds ?? 0,
      ...extra,
    },
    { headers: NO_STORE },
  )
}

/**
 * POST /api/ankieta-wartosci
 * { company, action: 'ping', seconds } – dolicza aktywne sekundy (najwyżej 90 na zgłoszenie),
 * { company, action: 'shown' } – ankieta pokazana, { company, action: 'later' } – przypomnij po kolejnej godzinie,
 * { company, action: 'submit', answers } – zapis odpowiedzi; drugi raz nie przyjmujemy (409).
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const p = await surveyParticipant(typeof body?.company === 'string' ? body.company : null)
  if (!p) return OFF()
  const supabase = createServiceRoleClient()
  const row = await load(p.userId)
  const action = body?.action

  if (action === 'ping') {
    if (row?.completed_at) return NextResponse.json({ enabled: false, completed: true }, { headers: NO_STORE })
    const seconds = clampPingSeconds(body?.seconds, row?.last_ping_at)
    const { data, error } = await supabase.rpc('value_survey_add_seconds', {
      p_user: p.userId,
      p_company: p.companyId,
      p_mode: p.mode,
      p_seconds: seconds,
    })
    if (error) {
      console.error('[ankieta-wartosci] ping', error.message)
      return NextResponse.json({ enabled: true, due: false }, { headers: NO_STORE })
    }
    const s = (Array.isArray(data) ? data[0] : data) as SurveyState | null
    return NextResponse.json(
      { enabled: true, due: isSurveyDue(s), activeSeconds: s?.active_seconds ?? 0 },
      { headers: NO_STORE },
    )
  }

  if (!row)
    return NextResponse.json(
      { success: false, error: SURVEY_TEXTS.errors.notAvailable },
      { status: 400, headers: NO_STORE },
    )
  if (row.completed_at)
    return NextResponse.json(
      { success: false, error: SURVEY_TEXTS.errors.already, completed: true },
      { status: 409, headers: NO_STORE },
    )

  if (action === 'shown') {
    if (!row.first_shown_at) {
      await supabase
        .from('value_survey')
        .update({ first_shown_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('user_id', p.userId)
        .is('first_shown_at', null)
    }
    return NextResponse.json({ success: true }, { headers: NO_STORE })
  }

  if (action === 'later') {
    await supabase
      .from('value_survey')
      .update({
        next_show_seconds: snoozedNextShow(row.active_seconds),
        dismiss_count: (row.dismiss_count ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', p.userId)
      .is('completed_at', null)
    return NextResponse.json({ success: true }, { headers: NO_STORE })
  }

  if (action === 'submit') {
    if (!isSurveyDue(row))
      return NextResponse.json(
        { success: false, error: SURVEY_TEXTS.errors.notAvailable },
        { status: 400, headers: NO_STORE },
      )
    const parsed = parseSurveyAnswers(body?.answers)
    if (!parsed.ok)
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400, headers: NO_STORE })
    const a = parsed.answers
    const fromPkd = await companyIndustry(p.companyId)
    const now = new Date().toISOString()
    // .is('completed_at', null): dwa kliknięcia „Wyślij” naraz zapiszą tylko pierwsze
    const { data, error } = await supabase
      .from('value_survey')
      .update({
        completed_at: now,
        updated_at: now,
        company_id: p.companyId,
        overall_score: a.overall_score,
        module_scores: a.module_scores,
        valuable_features: a.valuable_features,
        valuable_other: a.valuable_other,
        price_app: a.price_app,
        price_with_accounting: a.price_with_accounting,
        currency: SURVEY_TEXTS.currency,
        missing: a.missing,
        dream_feature: a.dream_feature,
        industry_key: fromPkd ?? a.industry_key,
        industry_source: fromPkd ? 'pkd' : a.industry_key ? 'answer' : null,
      })
      .eq('user_id', p.userId)
      .is('completed_at', null)
      .select('user_id')
    if (error) {
      console.error('[ankieta-wartosci] submit', error.message)
      return NextResponse.json(
        { success: false, error: SURVEY_TEXTS.errors.generic },
        { status: 500, headers: NO_STORE },
      )
    }
    if (!data?.length)
      return NextResponse.json(
        { success: false, error: SURVEY_TEXTS.errors.already, completed: true },
        { status: 409, headers: NO_STORE },
      )
    return NextResponse.json({ success: true }, { headers: NO_STORE })
  }

  return apiError(400, 'unknown_action')
}
