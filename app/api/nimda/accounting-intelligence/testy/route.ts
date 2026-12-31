import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isDecisionArea } from '@/lib/decisions/core'
import { anonymizationProblems, ANONYMIZE_LABEL } from '@/lib/decisions/anonymize'
import { personalDataHits } from '@/lib/si-msk/answer-quality-core'
import { calibrationReport, REGRESSION_EVALUATORS, runRegression, type ReferenceCase } from '@/lib/decisions/regression'
import { logIntelAccess } from '@/lib/decisions/intel-log'

export const dynamic = 'force-dynamic'

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim()
  return s ? s.slice(0, n) : null
}
const programVersion = () => (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7) || 'lokalnie'

/** Kalibracja na niezależnym zbiorze: decyzje z wynikiem kontroli specjalisty, urzędu, audytu albo testu. */
async function calibration(sb: ReturnType<typeof createServiceRoleClient>) {
  const { data: outs } = await sb
    .from('accounting_decision_outcomes')
    .select('decision_id, kind, source, recorded_at')
    .neq('source', 'ksiegowa')
    .in('kind', ['potwierdzona', 'zakwestionowana'])
    .order('recorded_at', { ascending: true })
    .limit(1000)
  const last = new Map<string, boolean>()
  for (const o of outs ?? []) last.set(o.decision_id, o.kind === 'potwierdzona')
  const ids = [...last.keys()]
  const rows: { confidence: number | null; label: string | null; confirmed: boolean }[] = []
  for (let i = 0; i < ids.length; i += 500) {
    const { data } = await sb
      .from('accounting_decisions')
      .select('id, ai_confidence, ai_confidence_label')
      .in('id', ids.slice(i, i + 500))
    for (const d of data ?? [])
      rows.push({
        confidence: d.ai_confidence == null ? null : Number(d.ai_confidence),
        label: d.ai_confidence_label,
        confirmed: last.get(d.id) ?? false,
      })
  }
  return calibrationReport(rows)
}

/**
 * GET /api/nimda/accounting-intelligence/testy – przypadki wzorcowe, przebiegi testów, kalibracja na niezależnym
 * zbiorze, wersje instrukcji księgowych dla AI. Tylko superadmin.
 */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sb = createServiceRoleClient()
  await logIntelAccess(sb, g.user.email || g.user.id, 'podgląd', 'Przypadki wzorcowe, testy i instrukcje AI')
  const [cases, runs, ins, insEv, active, cal] = await Promise.all([
    sb.from('accounting_reference_cases').select('*').order('created_at', { ascending: false }).limit(500),
    sb
      .from('accounting_eval_runs')
      .select('id, kind, program_version, cases, passed, failed, skipped, ece, results, created_by, created_at')
      .order('created_at', { ascending: false })
      .limit(20),
    sb.from('accounting_ai_instructions').select('*').order('created_at', { ascending: false }).limit(200),
    sb
      .from('accounting_ai_instruction_events')
      .select('instruction_id, action, actor, eval_run_id, justification, created_at')
      .order('created_at', { ascending: true })
      .limit(1000),
    sb.from('accounting_ai_instructions_active').select('id, area, version'),
    calibration(sb),
  ])
  if (cases.error)
    return NextResponse.json(
      { error: safeErrorText(cases.error.message) },
      { status: safeErrorStatus(cases.error.message) },
    )
  return NextResponse.json(
    {
      evaluators: Object.entries(REGRESSION_EVALUATORS).map(([code, e]) => ({
        code,
        label: e.label,
        example: e.example,
      })),
      cases: cases.data ?? [],
      runs: runs.data ?? [],
      instructions: ins.data ?? [],
      instructionEvents: insEv.data ?? [],
      active: active.data ?? [],
      calibration: cal,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

const parseJson = (v: unknown): { ok: true; value: unknown } | { ok: false } => {
  if (v == null || v === '') return { ok: true, value: {} }
  if (typeof v === 'object') return { ok: true, value: v }
  try {
    return { ok: true, value: JSON.parse(String(v)) }
  } catch {
    return { ok: false }
  }
}

/**
 * POST { action: 'add_case', area, title, description?, rule_code?, case_type?, input, expected, expected_decision?,
 *        legal_basis?, law_version? } – nowy przypadek wzorcowy (zanonimizowany).
 * POST { action: 'withdraw_case', id, reason }
 * POST { action: 'run_regression' } – uruchamia testy regresji na wszystkich aktywnych przypadkach i zapisuje przebieg.
 * POST { action: 'save_calibration' } – zapisuje bieżący pomiar kalibracji.
 * POST { action: 'add_instruction', area, text, reason } – nowa wersja instrukcji księgowej dla AI (nieaktywna).
 * POST { action: 'activate_instruction', id, person, justification } – aktywacja przez inną osobę po regresji bez błędów.
 * POST { action: 'withdraw_instruction', id, justification }
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const sb = createServiceRoleClient()
  const me = g.user.email || g.user.id
  const fail = (e: { message?: string } | null) =>
    NextResponse.json(
      {
        error:
          safeErrorText(
            e?.message?.replace(/^accounting_(reference_cases|eval_runs|ai_instructions|ai_instruction_events): /, ''),
          ) || 'Nie udało się zapisać',
      },
      { status: 400 },
    )
  const done = async (what: string, target?: string | null) => {
    await logIntelAccess(sb, me, what, target ?? null)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'add_case') {
    if (!isDecisionArea(body.area)) return NextResponse.json({ error: 'Wybierz obszar' }, { status: 400 })
    const input = parseJson(body.input)
    const expected = parseJson(body.expected)
    if (!input.ok || !expected.ok)
      return NextResponse.json(
        { error: 'Dane wejściowe i oczekiwany wynik muszą być w formacie JSON' },
        { status: 400 },
      )
    const text = [body.title, body.description, body.legal_basis].map(v => String(v ?? '')).join('\n')
    const problems = [
      ...anonymizationProblems(text),
      ...personalDataHits(JSON.stringify([input.value, expected.value])).map(h => ANONYMIZE_LABEL[h] ?? h),
    ]
    if (problems.length)
      return NextResponse.json(
        { error: `Przypadek wzorcowy musi być zanonimizowany – usuń: ${[...new Set(problems)].join(', ')}` },
        { status: 400 },
      )
    const { data, error } = await sb
      .from('accounting_reference_cases')
      .insert({
        area: body.area,
        title: clip(body.title, 300) ?? '',
        description: clip(body.description, 4000),
        rule_code: clip(body.rule_code, 100),
        case_type: clip(body.case_type, 100),
        input: input.value,
        expected: expected.value,
        expected_decision: ['zatwierdz', 'popraw', 'odrzuc'].includes(body.expected_decision)
          ? body.expected_decision
          : null,
        legal_basis: clip(body.legal_basis, 2000),
        law_version: clip(body.law_version, 300),
        created_by: me,
      })
      .select('id')
      .single()
    if (error || !data) return fail(error)
    return done('przypadek wzorcowy: dodanie', data.id)
  }

  if (body.action === 'withdraw_case') {
    const id = String(body.id ?? '')
    const { error } = await sb
      .from('accounting_reference_cases')
      .update({ withdrawn_at: new Date().toISOString(), withdrawn_by: me, withdraw_reason: clip(body.reason, 1000) })
      .eq('id', id)
    if (error) return fail(error)
    return done('przypadek wzorcowy: wycofanie', id)
  }

  if (body.action === 'run_regression') {
    const { data, error } = await sb
      .from('accounting_reference_cases')
      .select('id, title, rule_code, input, expected')
      .is('withdrawn_at', null)
      .limit(1000)
    if (error) return fail(error)
    const r = runRegression((data ?? []) as ReferenceCase[])
    const { data: run, error: e2 } = await sb
      .from('accounting_eval_runs')
      .insert({
        kind: 'regresja',
        program_version: programVersion(),
        cases: r.cases,
        passed: r.passed,
        failed: r.failed,
        skipped: r.skipped,
        results: r.results.map(x => ({ id: x.id, title: x.title, status: x.status, note: x.note ?? null })),
        created_by: me,
      })
      .select('id')
      .single()
    if (e2 || !run) return fail(e2)
    await logIntelAccess(sb, me, 'testy regresji', `${r.passed}/${r.cases} zaliczonych, ${r.failed} błędów`)
    return NextResponse.json({ ok: true, run: { id: run.id, ...r } })
  }

  if (body.action === 'save_calibration') {
    const c = await calibration(sb)
    const confirmed = c.bins.reduce((s, b) => s + b.confirmed, 0)
    const { error } = await sb.from('accounting_eval_runs').insert({
      kind: 'kalibracja',
      program_version: programVersion(),
      cases: c.n,
      passed: confirmed,
      failed: c.n - confirmed,
      skipped: 0,
      ece: c.ece,
      results: { bins: c.bins, byLabel: c.byLabel },
      created_by: me,
    })
    if (error) return fail(error)
    return done('pomiar kalibracji', c.ece == null ? `${c.n} przypadków (za mało na ECE)` : `ECE ${c.ece}`)
  }

  if (body.action === 'add_instruction') {
    if (!isDecisionArea(body.area)) return NextResponse.json({ error: 'Wybierz obszar' }, { status: 400 })
    const problems = anonymizationProblems(String(body.text ?? ''))
    if (problems.length)
      return NextResponse.json(
        { error: `Instrukcja dla wszystkich firm musi być zanonimizowana – usuń: ${problems.join(', ')}` },
        { status: 400 },
      )
    const { data, error } = await sb
      .from('accounting_ai_instructions')
      .insert({
        area: body.area,
        text: clip(body.text, 4000) ?? '',
        reason: clip(body.reason, 1000) ?? '',
        created_by: me,
        version: 0,
      })
      .select('id')
      .single()
    if (error || !data) return fail(error)
    return done('instrukcja AI: nowa wersja', data.id)
  }

  if (body.action === 'activate_instruction') {
    const id = String(body.id ?? '')
    const person = clip(body.person, 200)
    if (!person || person.length < 5)
      return NextResponse.json({ error: 'Podaj osobę, która zatwierdza wersję (imię, nazwisko)' }, { status: 400 })
    const { data: ins } = await sb
      .from('accounting_ai_instructions')
      .select('created_at, created_by')
      .eq('id', id)
      .maybeSingle()
    if (!ins) return NextResponse.json({ error: 'Nie ma takiej wersji' }, { status: 404 })
    const myName = (g.user.name ?? '').trim().toLowerCase()
    if (ins.created_by === me && myName.length >= 3 && person.toLowerCase().includes(myName))
      return NextResponse.json({ error: 'Wersję aktywuje inna osoba niż jej autor' }, { status: 400 })
    const { data: run } = await sb
      .from('accounting_eval_runs')
      .select('id')
      .eq('kind', 'regresja')
      .eq('failed', 0)
      .gte('passed', 1)
      .gte('created_at', ins.created_at)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!run)
      return NextResponse.json(
        { error: 'Najpierw uruchom testy regresji – aktywacja wymaga przebiegu bez błędów po dodaniu tej wersji' },
        { status: 409 },
      )
    const { error } = await sb.from('accounting_ai_instruction_events').insert({
      instruction_id: id,
      action: 'aktywacja',
      actor: person,
      eval_run_id: run.id,
      justification: clip(body.justification, 2000) ?? '',
    })
    if (error) return fail(error)
    return done(`instrukcja AI: aktywacja (zatwierdza ${person})`, id)
  }

  if (body.action === 'withdraw_instruction') {
    const id = String(body.id ?? '')
    const { error } = await sb.from('accounting_ai_instruction_events').insert({
      instruction_id: id,
      action: 'wycofanie',
      actor: me,
      justification: clip(body.justification, 2000) ?? '',
    })
    if (error) return fail(error)
    return done('instrukcja AI: wycofanie', id)
  }

  return apiError(400, 'unknown_action')
}
