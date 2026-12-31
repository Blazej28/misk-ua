import type { createServiceRoleClient } from '@/lib/supabase/server'
import {
  buildDecisionRow,
  LEGACY_DECISION_COLUMNS,
  markSuperseded,
  type DecisionInput,
  type OutcomeKind,
  type OutcomeSource,
} from './core'
import { decisionStats, type StatDecision, type StatOutcome } from './stats-core'
import { allRows } from '@/lib/supabase/fetch-all'

type Sb = ReturnType<typeof createServiceRoleClient>
type PgErr = { code?: string; message?: string } | null

/** Brak kolumny/widoku z migracji 404 (kod wdrożony przed uruchomieniem migracji). */
const isMissing404 = (e: PgErr) =>
  !!e && (e.code === '42703' || e.code === '42P01' || e.code === 'PGRST204' || e.code === 'PGRST205')

/** Obowiązująca (niezastąpiona) decyzja w przypadku – do powiązania korekty z poprzednim wpisem. */
export async function currentDecisionId(supabase: Sb, companyId: string, caseId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('accounting_decisions_current')
    .select('id')
    .eq('company_id', companyId)
    .eq('case_id', caseId)
    .order('decided_at', { ascending: false })
    .limit(1)
  if (error) return null
  return (data?.[0] as { id: string } | undefined)?.id ?? null
}

/**
 * Zapisuje decyzję księgowej. Gdy w przypadku jest już decyzja, nowa jest jej korektą (supersedes_id) – poprzednia
 * zostaje w historii. Równoległa korekta tej samej decyzji kończy się konfliktem (409), żeby nie rozgałęziać historii.
 */
export async function recordDecision(
  supabase: Sb,
  input: DecisionInput,
): Promise<{ ok: true; id: string | null } | { ok: false; status: number; error: string; pg?: PgErr }> {
  const built = buildDecisionRow(input)
  if ('error' in built) return { ok: false, status: 400, error: built.error }
  const row = built.row
  if (!input.supersedesId) row.supersedes_id = await currentDecisionId(supabase, input.companyId, String(row.case_id))
  let { data, error } = await supabase.from('accounting_decisions').insert(row).select('id').maybeSingle()
  if (error && isMissing404(error)) {
    const legacy = Object.fromEntries(LEGACY_DECISION_COLUMNS.map(k => [k, row[k]]))
    ;({ data, error } = await supabase.from('accounting_decisions').insert(legacy).select('id').maybeSingle())
  }
  if (error) {
    if (error.code === '23505')
      return {
        ok: false,
        status: 409,
        error: 'Ktoś właśnie zapisał decyzję w tej sprawie – odśwież i spróbuj ponownie',
      }
    return { ok: false, status: 500, error: 'Nie udało się zapisać decyzji', pg: error }
  }
  const id = (data as { id: string } | null)?.id ?? null
  // zakres „firma”: decyzja staje się regułą tej firmy (etap B) – nigdy regułą dla innych klientów
  if (id && row.scope === 'firma' && (input.decision === 'zatwierdz' || input.decision === 'popraw'))
    await createCompanyRule(supabase, input, id).catch(() => undefined)
  return { ok: true, id }
}

/** Reguła konkretnej firmy z decyzji księgowej o zakresie „firma” (dziennik poziomów zapisuje źródłową decyzję). */
async function createCompanyRule(supabase: Sb, input: DecisionInput, decisionId: string) {
  const decided = input.decision === 'popraw' ? 'poprawiona propozycja' : 'zatwierdzona propozycja'
  const { data, error } = await supabase
    .from('accounting_knowledge')
    .insert({
      area: input.area,
      kind: 'decyzja_ksiegowej',
      company_id: input.companyId,
      title: `${input.caseType ?? input.area}: ${input.ai.proposal}`.slice(0, 300),
      statement: [
        `${decided}: ${input.ai.proposal}`,
        input.correction ? `korekta: ${JSON.stringify(input.correction)}` : null,
        input.justification ? `uzasadnienie: ${input.justification}` : null,
      ]
        .filter(Boolean)
        .join('; ')
        .slice(0, 4000),
      exceptions: input.exceptions?.trim() || null,
      legal_basis: input.ai.legalBasis || null,
      law_version: input.ai.lawVersion ?? null,
      created_by: input.decidedBy,
    })
    .select('id')
    .single()
  if (error || !data) return
  await supabase.from('accounting_knowledge_events').insert({
    knowledge_id: (data as { id: string }).id,
    to_level: 'regula_firmy',
    actor: input.decidedBy,
    actor_role: 'ksiegowa',
    justification: input.justification?.trim() || 'decyzja księgowej dla podobnych przypadków firmy',
    evidence_decision_ids: [decisionId],
  })
}

/** Historia decyzji (z korektami i późniejszymi ustaleniami) dla firmy i obszaru. */
export async function loadDecisionHistory(supabase: Sb, companyId: string, area: string, year?: number, limit = 100) {
  const sel =
    'id, case_id, proposal_key, decision, correction, justification, scope, exceptions, supersedes_id, decided_by, decided_at'
  const q = (cols: string) => {
    let b = supabase.from('accounting_decisions').select(cols).eq('company_id', companyId).eq('area', area)
    if (year) b = b.eq('year', year)
    return b.order('decided_at', { ascending: false }).limit(limit)
  }
  let { data, error } = await q(sel)
  if (error && isMissing404(error))
    ({ data, error } = await q('id, proposal_key, decision, correction, justification, decided_by, decided_at'))
  if (error) return []
  const rows = (data ?? []) as unknown as {
    id: string
    proposal_key: string
    supersedes_id?: string | null
    decided_at: string
  }[]
  const outcomes = await loadOutcomes(
    supabase,
    companyId,
    rows.map(r => r.id),
  )
  return markSuperseded(rows).map(r => ({ ...r, outcomes: outcomes[r.id] ?? [] }))
}

async function loadOutcomes(supabase: Sb, companyId: string, ids: string[]) {
  const out: Record<string, { kind: OutcomeKind; source: OutcomeSource; description: string; recorded_at: string }[]> =
    {}
  if (!ids.length) return out
  const { data, error } = await supabase
    .from('accounting_decision_outcomes')
    .select('decision_id, kind, source, description, recorded_at')
    .eq('company_id', companyId)
    .in('decision_id', ids)
    .order('recorded_at', { ascending: true })
  if (error) return out
  for (const o of (data ?? []) as {
    decision_id: string
    kind: OutcomeKind
    source: OutcomeSource
    description: string
    recorded_at: string
  }[])
    (out[o.decision_id] ??= []).push({
      kind: o.kind,
      source: o.source,
      description: o.description,
      recorded_at: o.recorded_at,
    })
  return out
}

/** Dopisuje późniejsze ustalenie o decyzji (np. błąd wykryty po zatwierdzeniu). */
export async function recordOutcome(
  supabase: Sb,
  o: {
    companyId: string
    decisionId: string
    kind: OutcomeKind
    source: OutcomeSource
    description: string
    legalBasis?: string | null
    recordedBy: string
  },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const description = o.description.trim().slice(0, 2000)
  if (description.length < 5) return { ok: false, status: 400, error: 'Opisz, co ustalono' }
  const { error } = await supabase.from('accounting_decision_outcomes').insert({
    decision_id: o.decisionId,
    company_id: o.companyId,
    kind: o.kind,
    source: o.source,
    description,
    legal_basis: o.legalBasis?.trim().slice(0, 2000) || null,
    recorded_by: o.recordedBy,
  })
  if (error) {
    if (isMissing404(error)) return { ok: false, status: 409, error: 'Rejestr ustaleń nie jest jeszcze gotowy' }
    if (/nie należy do tej firmy/.test(error.message ?? ''))
      return { ok: false, status: 404, error: 'Nie ma takiej decyzji' }
    return { ok: false, status: 500, error: 'Nie udało się zapisać' }
  }
  return { ok: true }
}

/**
 * Historia decyzji w regule (wszystkie firmy, tylko liczby – bez danych innych klientów) do kalibracji pewności.
 * Liczy obowiązujące decyzje w przypadkach i ustalenia po decyzji.
 */
export async function ruleHistory(supabase: Sb, area: string, ruleCode: string) {
  const empty = {
    decided: 0,
    approved: 0,
    corrected: 0,
    rejected: 0,
    errorsAfterApproval: 0,
    independentChecked: 0,
    independentConfirmed: 0,
  }
  const { data, error } = await allRows(
    supabase
      .from('accounting_decisions')
      .select('id, case_id, proposal_key, company_id, area, decision, supersedes_id, decided_at')
      .eq('area', area)
      .eq('rule_code', ruleCode)
      .order('decided_at', { ascending: false }),
  )
  if (error || !data?.length) return empty
  const rows = data as StatDecision[]
  const ids = rows.map(r => r.id)
  const outs: StatOutcome[] = []
  for (let i = 0; i < ids.length; i += 500) {
    const { data: o } = await supabase
      .from('accounting_decision_outcomes')
      .select('decision_id, kind, source')
      .in('decision_id', ids.slice(i, i + 500))
      .order('recorded_at', { ascending: true })
    outs.push(...((o ?? []) as StatOutcome[]))
  }
  const t = decisionStats(rows, outs).total
  return {
    decided: t.approved + t.corrected + t.rejected,
    approved: t.approved,
    corrected: t.corrected,
    rejected: t.rejected,
    errorsAfterApproval: t.errorsAfterApproval,
    independentChecked: t.independentChecked,
    independentConfirmed: t.independentConfirmed,
  }
}
