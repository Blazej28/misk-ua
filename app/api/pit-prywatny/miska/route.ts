import { NextRequest, NextResponse } from 'next/server'
import { gateway, stepCountIs } from 'ai'
import { generateText } from '@/lib/ai/private'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { sanitizeHistory, SI_MODEL } from '@/lib/si-msk/scope'
import { buildPersonalBlock, collectSources, OFFICIAL_TAX_DOMAINS, personalSystemPrompt } from '@/lib/personal/advisor'
import { effectivePlan, isPlan, normalizeQuestion, PERSONAL_DAILY_LIMIT, PERSONAL_MAX_QUESTION, periodStart, PLAN_INFO, questionLimit } from '@/lib/personal/plans'
import { PRICES_VISIBLE } from '@/lib/pricing/visibility'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MISSING = 'MiSKA w koncie prywatnym włączy się za chwilę (trwa aktualizacja bazy).'
/** Ta sama odpowiedź na powtórzone pytanie przez 14 dni, bez zużywania limitu. */
const REPEAT_DAYS = 14

type Supa = ReturnType<typeof createServiceRoleClient>

async function planState(supabase: Supa, userId: string) {
  const [{ data: planRow, error }, used, today] = await Promise.all([
    supabase.from('personal_plans').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('personal_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('repeated', false).gte('created_at', periodStart()),
    supabase.from('personal_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString()),
  ])
  if (error || used.error) return { error: error ?? used.error }
  const plan = effectivePlan(planRow)
  const limit = questionLimit(plan, planRow?.extra_questions ?? 0)
  return {
    plan,
    limit,
    used: used.count ?? 0,
    usedToday: today.count ?? 0,
    validUntil: planRow?.valid_until ?? null,
    requestedPlan: planRow?.requested_plan ?? null,
  }
}

async function requirePersonal() {
  const u = await requireUser()
  if (u.error) return { error: u.error }
  const supabase = createServiceRoleClient()
  const { data: account } = await supabase.from('personal_accounts').select('*').eq('user_id', u.user.id).maybeSingle()
  if (!account) return { error: NextResponse.json({ error: 'Najpierw załóż konto prywatne' }, { status: 404 }) }
  return { user: u.user, account, supabase }
}

/** GET – pakiet, wykorzystane pytania, cennik pakietów i ostatnie rozmowy. */
export async function GET() {
  const g = await requirePersonal()
  if ('error' in g) return g.error
  const s = await planState(g.supabase, g.user.id)
  if ('error' in s) return NextResponse.json({ ready: false, error: isMissingTable(s.error) ? MISSING : s.error?.message }, { status: 200 })
  const { data: recent } = await g.supabase
    .from('personal_ai_usage')
    .select('question, answer, created_at')
    .eq('user_id', g.user.id)
    .order('created_at', { ascending: false })
    .limit(10)
  return NextResponse.json(
    { ready: true, ...s, remaining: Math.max(0, s.limit - s.used), dailyLimit: PERSONAL_DAILY_LIMIT, plans: PRICES_VISIBLE ? PLAN_INFO : Object.fromEntries(Object.entries(PLAN_INFO).map(([k, v]) => [k, { ...v, price: 0 }])), recent: (recent ?? []).reverse() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { messages } – pytanie do MiSKI o własne podatki (tylko dane prywatne tej osoby).
 * POST { action: 'request_plan', plan } – prośba o pakiet (płatności jeszcze nie ma, odezwiemy się).
 * POST { action: 'set_plan', user_id, plan, valid_until?, extra_questions? } – tylko superadmin, po wpłacie.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))

  if (body?.action === 'set_plan') {
    const u = await requireUser()
    if (u.error) return u.error
    if (u.user.role !== 'super_admin') return NextResponse.json({ error: 'Brak uprawnień' }, { status: 403 })
    if (!isPlan(body.plan) || typeof body.user_id !== 'string') return NextResponse.json({ error: 'Nieprawidłowe dane' }, { status: 400 })
    const { error } = await createServiceRoleClient().from('personal_plans').upsert({
      user_id: body.user_id,
      plan: body.plan,
      valid_until: typeof body.valid_until === 'string' ? body.valid_until : null,
      extra_questions: Math.max(0, Math.trunc(Number(body.extra_questions) || 0)),
      requested_plan: null,
      updated_by: u.user.id,
      updated_at: new Date().toISOString(),
    })
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  const g = await requirePersonal()
  if ('error' in g) return g.error
  const { supabase, user, account } = g

  if (body?.action === 'request_plan') {
    if (!isPlan(body.plan) || body.plan === 'free') return NextResponse.json({ error: 'Wybierz pakiet' }, { status: 400 })
    const { error } = await supabase
      .from('personal_plans')
      .upsert({ user_id: user.id, requested_plan: body.plan, requested_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) return NextResponse.json({ error: isMissingTable(error) ? MISSING : error.message }, { status: isMissingTable(error) ? 409 : 500 })
    return NextResponse.json({ ok: true })
  }

  if (process.env.SI_MSK_DISABLED === '1') return NextResponse.json({ error: 'MiSKA jest chwilowo wyłączona' }, { status: 503 })
  const hist = sanitizeHistory(body?.messages)
  if ('error' in hist) return NextResponse.json({ error: hist.error }, { status: 400 })
  const question = hist.messages[hist.messages.length - 1].content.slice(0, PERSONAL_MAX_QUESTION)
  const norm = normalizeQuestion(question)

  const s = await planState(supabase, user.id)
  if ('error' in s) return NextResponse.json({ error: isMissingTable(s.error) ? MISSING : 'MiSKA nie jest dostępna' }, { status: 503 })

  // To samo pytanie niedawno: oddajemy zapisaną odpowiedź, bez zużywania limitu i bez kosztu AI
  const since = new Date(Date.now() - REPEAT_DAYS * 86_400_000).toISOString()
  const { data: prev } = await supabase
    .from('personal_ai_usage')
    .select('answer')
    .eq('user_id', user.id)
    .eq('question_norm', norm)
    .not('answer', 'is', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
  if (prev?.[0]?.answer && hist.messages.length === 1) {
    await supabase.from('personal_ai_usage').insert({ user_id: user.id, question, question_norm: norm, answer: prev[0].answer, repeated: true, model: 'cache' })
    return NextResponse.json({ answer: prev[0].answer, repeated: true, remaining: Math.max(0, s.limit - s.used) })
  }

  if (s.usedToday >= PERSONAL_DAILY_LIMIT) {
    return NextResponse.json({ error: `Na dziś to już ${PERSONAL_DAILY_LIMIT} pytań. Wróć jutro.`, limit: true }, { status: 429 })
  }
  if (s.used >= s.limit) {
    return NextResponse.json(
      { error: `Wykorzystano ${s.limit} pytań w pakiecie ${PLAN_INFO[s.plan].name} na ten rok. Wybierz większy pakiet, żeby pytać dalej.`, limit: true, plan: s.plan },
      { status: 402 },
    )
  }

  // Rezerwujemy pytanie przed wywołaniem modelu (równoległe żądania nie ominą limitu)
  const { data: row, error: insErr } = await supabase
    .from('personal_ai_usage')
    .insert({ user_id: user.id, question, question_norm: norm, model: SI_MODEL })
    .select('id')
    .single()
  if (insErr || !row) return NextResponse.json({ error: 'MiSKA nie jest dostępna' }, { status: 503 })

  // Wyłącznie dane prywatne tej osoby
  const [{ data: returns }, { data: documents }] = await Promise.all([
    supabase.from('tax_returns').select('year, form, status, input, result').eq('user_id', user.id).is('company_id', null).order('year', { ascending: false }).limit(8),
    supabase.from('personal_tax_documents').select('year, kind, payer_name, extracted').eq('user_id', user.id).order('year', { ascending: false }).limit(20),
  ])
  const block = buildPersonalBlock({
    name: [account.first_name, account.last_name].filter(Boolean).join(' '),
    returns: returns ?? [],
    documents: documents ?? [],
  })
  const today = new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'long', day: 'numeric' })

  const base = { model: SI_MODEL, system: personalSystemPrompt(block, today, true), messages: hist.messages, maxOutputTokens: 4000 }
  try {
    // Wyszukiwanie tylko w oficjalnych źródłach (podatki.gov.pl, interpretacje KIS, ustawy w ISAP)
    let result
    try {
      result = await generateText({
        ...base,
        tools: { szukaj_w_przepisach: gateway.tools.perplexitySearch({ searchDomainFilter: [...OFFICIAL_TAX_DOMAINS], maxResults: 5, country: 'PL' }) },
        stopWhen: stepCountIs(3),
        abortSignal: AbortSignal.timeout(50_000),
      })
    } catch (e) {
      console.error('[pit-prywatny/miska] search unavailable:', (e as Error).name)
      result = await generateText({ ...base, system: personalSystemPrompt(block, today, false), abortSignal: AbortSignal.timeout(40_000) })
    }
    const sources = collectSources(result)
    const answer = result.text.trim() + (sources.length ? `\n\nŹródła:\n${sources.map(s => `• ${s.title ? `${s.title}: ` : ''}${s.url}`).join('\n')}` : '')
    await supabase
      .from('personal_ai_usage')
      .update({ answer, input_tokens: result.totalUsage?.inputTokens ?? null, output_tokens: result.totalUsage?.outputTokens ?? null })
      .eq('id', row.id)
    return NextResponse.json({ answer, sources, remaining: Math.max(0, s.limit - s.used - 1) })
  } catch (e) {
    console.error('[pit-prywatny/miska] model error:', (e as Error).name)
    // nieudane pytanie nie zużywa limitu
    await supabase.from('personal_ai_usage').delete().eq('id', row.id)
    return NextResponse.json({ error: 'MiSKA nie odpowiedziała. Spróbuj za chwilę.' }, { status: 502 })
  }
}
