import { createServiceRoleClient } from '@/lib/supabase/server'
import type { AlertItem, ProjectMoney } from './core'

/**
 * Przypięcia kosztów do pozycji budżetu i zapamiętany stan ostrzeżeń projektu (migracja pakietu budowlanego).
 * Przed migracją: brak przypięć (available = false), stan ostrzeżeń się nie zapisuje.
 */
export const isMissingConstruction = (msg?: string | null) =>
  !!msg &&
  /project_budget_assignments|project_diary_entries|project_budget_alerts/.test(msg) &&
  /does not exist|schema cache|Could not find/i.test(msg)

export async function loadAssignments(projectId: string): Promise<{ map: Map<string, string>; available: boolean }> {
  const { data, error } = await createServiceRoleClient()
    .from('project_budget_assignments')
    .select('cost_key, line_id')
    .eq('project_id', projectId)
  if (error) return { map: new Map(), available: false }
  return {
    map: new Map(((data ?? []) as { cost_key: string; line_id: string }[]).map(r => [r.cost_key, r.line_id])),
    available: true,
  }
}

export interface AlertState {
  at: string
  keys: string[]
  items: { level: AlertItem['level']; code: AlertItem['code']; text: string }[]
  figures?: Partial<ProjectMoney> & { roi?: number | null; margin?: number | null }
  /** Klucze, o których już powiadomiono */
  notified?: string[]
}

export async function loadAlertStates(projectIds: string[]): Promise<Map<string, AlertState>> {
  if (!projectIds.length) return new Map()
  const { data, error } = await createServiceRoleClient()
    .from('project_budget_alerts')
    .select('project_id, state')
    .in('project_id', projectIds)
  if (error) return new Map()
  return new Map(((data ?? []) as { project_id: string; state: AlertState }[]).map(r => [r.project_id, r.state]))
}

/** Zapisuje bieżące ostrzeżenia i liczby projektu (Panel inwestora czyta je bez liczenia budżetu od nowa). */
export async function saveAlertState(
  project: { id: string; company_id: string },
  alerts: AlertItem[],
  figures: AlertState['figures'],
  notified?: string[],
): Promise<AlertState | null> {
  const db = createServiceRoleClient()
  const prev = (await loadAlertStates([project.id])).get(project.id) ?? null
  const keys = alerts.map(a => a.key).sort()
  const state: AlertState = {
    at: new Date().toISOString(),
    keys,
    items: alerts.map(a => ({ level: a.level, code: a.code, text: a.text })),
    figures,
    // ostrzeżenie, które zniknęło i wróci, znów powiadomi
    notified: notified ?? (prev?.notified ?? []).filter(k => keys.includes(k)),
  }
  // Bez zmian w ostrzeżeniach i liczbach – nie zapisujemy przy każdym otwarciu karty
  if (
    prev &&
    !notified &&
    prev.keys?.join('|') === keys.join('|') &&
    JSON.stringify(prev.figures) === JSON.stringify(figures) &&
    (prev.notified ?? []).every(k => keys.includes(k))
  )
    return prev
  const { error } = await db
    .from('project_budget_alerts')
    .upsert(
      { project_id: project.id, company_id: project.company_id, state, updated_at: state.at },
      { onConflict: 'project_id' },
    )
  if (error) {
    if (!isMissingConstruction(error.message) && !/does not exist/i.test(error.message))
      console.error('[construction] stan ostrzeżeń:', error.message)
    return null
  }
  return state
}
