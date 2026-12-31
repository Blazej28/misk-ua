import type { SupabaseClient } from '@supabase/supabase-js'
import { currentPerCase, type StatDecision } from './stats-core'
import {
  conflictAllows,
  conflictKey,
  conflictState,
  detectConflicts,
  type ConflictDecisionRow,
  type ConflictEventRow,
} from './conflicts-core'

/** Etap D: odczyt decyzji i konfliktów (serwer, service_role). */
export type DecisionRow = StatDecision & ConflictDecisionRow
type Row = DecisionRow

/** Konflikty decyzji (wykryte z obowiązujących decyzji z 365 dni) z ich dziennikiem. Zapisuje nowo wykryte. */
export async function loadConflicts(sb: SupabaseClient, rows: Row[]) {
  const current = currentPerCase(rows).map(c => c.current)
  const detected = detectConflicts(current)
  const keys = detected.map(c => c.key)
  const { data: evs } = keys.length
    ? await sb
        .from('accounting_conflict_events')
        .select('conflict_key, action, resolution, chosen_decision, condition, note, actor, actor_role, created_at')
        .in('conflict_key', keys)
        .order('created_at', { ascending: true })
    : { data: [] }
  const events = (evs ?? []) as (ConflictEventRow & { note: string | null; actor: string; actor_role: string | null })[]
  const known = new Set(events.map(e => e.conflict_key))
  for (const c of detected.filter(c => !known.has(c.key))) {
    const ins = {
      conflict_key: c.key,
      area: c.area,
      action: 'wykryty',
      actor: 'system',
      decision_ids: c.sides.flatMap(s => s.decision_ids).slice(0, 500),
    }
    const { error } = await sb.from('accounting_conflict_events').insert(ins)
    if (!error)
      events.push({
        ...ins,
        resolution: null,
        chosen_decision: null,
        condition: null,
        note: null,
        actor_role: null,
        created_at: new Date().toISOString(),
      })
  }
  return detected.map(c => ({
    ...c,
    state: conflictState(events, c.key),
    events: events.filter(e => e.conflict_key === c.key),
  }))
}

export async function loadDecisionRows(sb: SupabaseClient, days: number, areas?: string[]) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const sel =
    'id, case_id, proposal_key, company_id, area, year, document_type, model_version, case_type, rule_code, ai_confidence_label, decision, legal_basis, law_version, exceptions, business_context, supersedes_id, decided_at'
  const rows: Row[] = []
  for (let page = 0; page < 10; page++) {
    let q = sb.from('accounting_decisions').select(sel).gte('decided_at', since)
    if (areas?.length) q = q.in('area', areas)
    const { data, error } = await q
      .order('decided_at', { ascending: false })
      .order('id')
      .range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as unknown as Row[]))
    if ((data ?? []).length < 1000) break
  }
  return rows
}

/**
 * Sporna reguła nie przechodzi dalej: zwraca powód blokady, gdy któraś z decyzji-dowodów należy do otwartego
 * konfliktu (albo do strony, która przegrała rozstrzygnięcie). null = można.
 */
export async function disputedEvidence(sb: SupabaseClient, decisionIds: string[]): Promise<string | null> {
  if (!decisionIds.length) return null
  const { data: ev } = await sb
    .from('accounting_decisions')
    .select('id, area, rule_code, case_type, decision')
    .in('id', decisionIds.slice(0, 500))
  const evidence = (ev ?? []) as {
    id: string
    area: string
    rule_code: string | null
    case_type: string | null
    decision: string
  }[]
  if (!evidence.length) return null
  const rows = await loadDecisionRows(sb, 365, [...new Set(evidence.map(e => e.area))])
  const conflicts = await loadConflicts(sb, rows)
  for (const e of evidence) {
    const c = conflicts.find(x => x.key === conflictKey(e))
    const check = conflictAllows(c ? c.state : null, e.decision)
    if (!check.ok) return check.reason ?? 'Sporna reguła'
  }
  return null
}
