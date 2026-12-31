import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isDecisionArea } from '@/lib/decisions/core'
import { anonymizationProblems } from '@/lib/decisions/anonymize'
import { conflictAllows, conflictKey } from '@/lib/decisions/conflicts-core'
import { disputedEvidence, loadConflicts, loadDecisionRows } from '@/lib/decisions/conflicts-store'
import { logIntelAccess } from '@/lib/decisions/intel-log'
import {
  canProposeFromDecisions,
  isKnowledgeKind,
  isKnowledgeLevel,
  COMPANY_ONLY_KINDS,
} from '@/lib/decisions/knowledge-core'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim()
  return s ? s.slice(0, n) : null
}
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/**
 * GET /api/nimda/wiedza-ksiegowa?area&level
 * Wiedza księgowa z poziomami i dziennikiem oraz kandydaci na reguły ogólne: zgodne decyzje księgowych
 * (ta sama reguła i rodzaj przypadku) z co najmniej 2 firm. Tylko superadmin.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const sb = createServiceRoleClient()
  await logIntelAccess(sb, g.user.email || g.user.id, 'podgląd', 'Wiedza księgowa')
  let q = sb
    .from('accounting_knowledge')
    .select(
      'id, area, kind, company_id, title, statement, exceptions, legal_basis, source_ref, law_version, valid_from, valid_to, level, created_by, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(500)
  const area = sp.get('area')
  const level = sp.get('level')
  if (isDecisionArea(area)) q = q.eq('area', area)
  if (isKnowledgeLevel(level)) q = q.eq('level', level)
  const { data: items, error } = await q
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  const ids = (items ?? []).map(i => i.id)
  const { data: events } = ids.length
    ? await sb
        .from('accounting_knowledge_events')
        .select(
          'knowledge_id, from_level, to_level, actor, actor_role, justification, evidence_decision_ids, created_at',
        )
        .in('knowledge_id', ids)
        .order('created_at', { ascending: true })
    : { data: [] }

  // kandydaci: obowiązujące decyzje Zatwierdź/Popraw z ostatnich 365 dni, pogrupowane po obszarze, regule i przypadku
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString()
  const { data: dec } = await allRows(
    sb
      .from('accounting_decisions_current')
      .select('id, company_id, area, rule_code, case_type, decision, ai_proposal, decided_at')
      .in('decision', ['zatwierdz', 'popraw'])
      .gte('decided_at', since),
  )
  const decIds = (dec ?? []).map(d => d.id)
  const { data: outs } = decIds.length
    ? await sb.from('accounting_decision_outcomes').select('decision_id, kind').in('decision_id', decIds.slice(0, 1000))
    : { data: [] }
  const outBy = new Map<string, { kind: string }[]>()
  for (const o of outs ?? []) outBy.set(o.decision_id, [...(outBy.get(o.decision_id) ?? []), { kind: o.kind }])
  interface Dec {
    id: string
    company_id: string
    area: string
    rule_code: string | null
    case_type: string | null
    decision: string
    ai_proposal: string | null
    decided_at: string
  }
  const groups = new Map<
    string,
    { area: string; rule_code: string | null; case_type: string | null; decisions: Dec[] }
  >()
  for (const d of (dec ?? []) as Dec[]) {
    const k = `${d.area}|${d.rule_code ?? ''}|${d.case_type ?? ''}|${d.decision}`
    const gr = groups.get(k) ?? { area: d.area, rule_code: d.rule_code, case_type: d.case_type, decisions: [] }
    gr.decisions.push(d)
    groups.set(k, gr)
  }
  // konflikty decyzji: sporna reguła nie trafia do kandydatów na wiedzę wspólną (etap D)
  const conflicts = await loadConflicts(sb, await loadDecisionRows(sb, 365)).catch(() => [])
  const candidates = [...groups.values()]
    .map(gr => {
      const list = gr.decisions.map(d => ({ ...d, outcomes: outBy.get(d.id) ?? [] }))
      const conflict = conflicts.find(c => c.key === conflictKey(gr))
      const allowed = conflictAllows(conflict ? conflict.state : null, list[0].decision)
      const base = canProposeFromDecisions(list)
      const check = allowed.ok ? base : { ok: false, reason: allowed.reason }
      return {
        area: gr.area,
        rule_code: gr.rule_code,
        case_type: gr.case_type,
        decision: list[0].decision,
        proposal: list[0].ai_proposal,
        companies: new Set(list.map(d => d.company_id)).size,
        decision_ids: list.map(d => d.id),
        ok: check.ok,
        reason: check.reason ?? null,
        conflict: conflict ? (conflict.state.open ? 'otwarty' : 'rozstrzygniety') : null,
        condition: allowed.condition ?? null,
      }
    })
    .filter(c => c.companies >= 2)
  return NextResponse.json(
    { items: items ?? [], events: events ?? [], candidates },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { action: 'add', area, kind, company_id?, title, statement, exceptions?, legal_basis?, source_ref?, law_version?, valid_from?, valid_to? }
 * POST { action: 'transition', id, to_level, justification, person? } – person (imię, nazwisko, uprawnienia) to osoba,
 *   która zweryfikowała albo zatwierdziła regułę (wymagana przy „Zatwierdzona przez specjalistę”; przy weryfikacji
 *   – gdy weryfikował ktoś inny niż zalogowany administrator). Baza wymaga różnych osób na kolejnych poziomach.
 * POST { action: 'propose', area, title, statement, justification, decision_ids } – propozycja reguły ogólnej z decyzji.
 * Reguły przejść (kto, z jakiego poziomu, ile firm) pilnuje baza.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const sb = createServiceRoleClient()
  const actor = g.user.id
  const dbErr = (e: { message?: string } | null) =>
    NextResponse.json(
      { error: safeErrorText(e?.message?.replace(/^accounting_knowledge(_events)?: /, '')) || 'Nie udało się zapisać' },
      { status: 400 },
    )

  if (body.action === 'add' || body.action === 'propose') {
    if (!isDecisionArea(body.area)) return NextResponse.json({ error: 'Wybierz obszar' }, { status: 400 })
    const kind = body.action === 'propose' ? 'decyzja_ksiegowej' : body.kind
    if (!isKnowledgeKind(kind)) return NextResponse.json({ error: 'Wybierz rodzaj wiedzy' }, { status: 400 })
    const companyId = body.action === 'propose' ? null : clip(body.company_id, 100)
    if (!companyId && COMPANY_ONLY_KINDS.includes(kind))
      return NextResponse.json({ error: 'Ten rodzaj wiedzy dotyczy jednej firmy – podaj firmę' }, { status: 400 })
    // wiedza dla wszystkich firm: bez danych konkretnej firmy (Accounting Intelligence 360, pkt 8)
    if (!companyId) {
      const ids = Array.isArray(body.decision_ids) ? body.decision_ids.map(String).slice(0, 500) : []
      let names: string[] = []
      if (ids.length) {
        const { data: ds } = await sb.from('accounting_decisions').select('company_id').in('id', ids)
        const cos = [...new Set((ds ?? []).map(d => d.company_id as string))]
        const { data: cn } = cos.length ? await sb.from('companies').select('name').in('id', cos) : { data: [] }
        names = (cn ?? []).map(c => c.name as string)
      }
      const problems = anonymizationProblems(
        [body.title, body.statement, body.exceptions].map(v => String(v ?? '')).join('\n'),
        names,
      )
      if (problems.length)
        return NextResponse.json(
          { error: `Wiedza dla wszystkich firm musi być zanonimizowana – usuń: ${problems.join(', ')}` },
          { status: 400 },
        )
    }
    if (body.action === 'propose') {
      const ids = Array.isArray(body.decision_ids) ? body.decision_ids.map(String).slice(0, 500) : []
      const disputed = await disputedEvidence(sb, ids)
      if (disputed) return NextResponse.json({ error: disputed }, { status: 409 })
    }
    for (const d of ['valid_from', 'valid_to'])
      if (body[d] && !isDate(body[d])) return NextResponse.json({ error: 'Błędna data' }, { status: 400 })
    const { data, error } = await sb
      .from('accounting_knowledge')
      .insert({
        area: body.area,
        kind,
        company_id: companyId,
        title: clip(body.title, 300) ?? '',
        statement: clip(body.statement, 4000) ?? '',
        exceptions: clip(body.exceptions, 2000),
        legal_basis: clip(body.legal_basis, 2000),
        source_ref: clip(body.source_ref, 500),
        law_version: clip(body.law_version, 300),
        valid_from: body.valid_from || null,
        valid_to: body.valid_to || null,
        created_by: actor,
      })
      .select('id')
      .single()
    if (error || !data) return dbErr(error)
    await logIntelAccess(sb, g.user.email || g.user.id, `wiedza: ${body.action}`, data.id)
    if (body.action === 'propose') {
      const ids = Array.isArray(body.decision_ids) ? body.decision_ids.map(String).slice(0, 500) : []
      const e = await sb.from('accounting_knowledge_events').insert({
        knowledge_id: data.id,
        to_level: 'propozycja_ogolna',
        actor,
        actor_role: 'administrator',
        justification: clip(body.justification, 2000) ?? '',
        evidence_decision_ids: ids,
      })
      if (e.error) {
        // pozycja bez poziomu zostaje „do ustalenia” – wycofujemy ją, żeby nie wisiała
        await sb.from('accounting_knowledge_events').insert({
          knowledge_id: data.id,
          to_level: 'wycofana',
          actor,
          actor_role: 'system',
          justification: 'propozycja odrzucona przez reguły przejść',
        })
        return dbErr(e.error)
      }
    }
    return NextResponse.json({ ok: true, id: data.id })
  }

  if (body.action === 'transition') {
    if (!isKnowledgeLevel(body.to_level)) return NextResponse.json({ error: 'Nieznany poziom' }, { status: 400 })
    const justification = clip(body.justification, 2000) ?? ''
    const person = clip(body.person, 300)
    let role = 'administrator'
    let who = actor
    if (body.to_level === 'zatwierdzona_specjalista') {
      if (!person || person.length < 5)
        return NextResponse.json(
          { error: 'Podaj specjalistę: imię, nazwisko i uprawnienia (np. doradca podatkowy nr …)' },
          { status: 400 },
        )
      role = 'specjalista'
      who = `specjalista: ${person}`
    } else if (body.to_level === 'zweryfikowana_niezaleznie' && person) {
      who = `weryfikator: ${person}`
    }
    if (['propozycja_ogolna', 'zweryfikowana_niezaleznie', 'zatwierdzona_specjalista'].includes(body.to_level)) {
      const { data: prev } = await sb
        .from('accounting_knowledge_events')
        .select('evidence_decision_ids')
        .eq('knowledge_id', String(body.id ?? ''))
      const evidence = [...new Set((prev ?? []).flatMap(p => (p.evidence_decision_ids ?? []) as string[]))]
      const disputed = await disputedEvidence(sb, evidence)
      if (disputed) return NextResponse.json({ error: disputed }, { status: 409 })
    }
    const { error } = await sb.from('accounting_knowledge_events').insert({
      knowledge_id: String(body.id ?? ''),
      to_level: body.to_level,
      actor: who,
      actor_role: role,
      justification,
    })
    if (error) return dbErr(error)
    await logIntelAccess(sb, g.user.email || g.user.id, `wiedza: poziom ${body.to_level}`, String(body.id ?? ''))
    return NextResponse.json({ ok: true })
  }
  return apiError(400, 'unknown_action')
}
