import { createServiceRoleClient } from '@/lib/supabase/server'
import { AL_T } from './texts'
import { groupEntries, UNDO_LIMIT, type ActivityEntry, type ActivityRow } from './core'

const COLS = 'id, company_id, actor, op_id, table_name, row_key, parent_key, action, record_label, page, old_data, new_data, undoable, undo_block, undone_at, created_at'

/** Brak tabeli (baza bez migracji 289) – historia po prostu pusta. */
const missingTable = (msg: string | undefined) => !!msg && /company_activity_log|misk_undo_ops|schema cache|does not exist/i.test(msg)

/** Ostatnie operacje osoby w firmie (do przycisku „Cofnij”), najnowsze pierwsze. */
export async function myRecentEntries(companyId: string, userId: string): Promise<ActivityEntry[]> {
  const db = createServiceRoleClient()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await db
    .from('company_activity_log')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('actor', userId)
    .is('undone_at', null)
    .gte('created_at', since)
    .order('id', { ascending: false })
    .limit(800)
  if (error) {
    if (missingTable(error.message)) return []
    throw new Error(error.message)
  }
  return groupEntries((data ?? []) as ActivityRow[]).slice(0, UNDO_LIMIT)
}

export async function undoOps(companyId: string, userId: string, ops: string[]): Promise<number> {
  const db = createServiceRoleClient()
  const { data, error } = await db.rpc('misk_undo_ops', { p_ops: ops, p_actor: userId, p_company: companyId })
  if (error) throw new Error(missingTable(error.message) ? AL_T.notEnabled : error.message)
  return Number(data ?? 0)
}

export interface HistoryFilter {
  actor?: string | null
  q?: string | null
  beforeId?: number | null
}

/** Historia firmy (wszyscy), strona po ~300 zmian. */
export async function companyHistory(companyId: string, f: HistoryFilter) {
  const db = createServiceRoleClient()
  let q = db.from('company_activity_log').select(COLS).eq('company_id', companyId).order('id', { ascending: false }).limit(300)
  if (f.actor) q = q.eq('actor', f.actor)
  if (f.beforeId) q = q.lt('id', f.beforeId)
  if (f.q) q = q.ilike('record_label', `%${f.q.replace(/[%_,()]/g, ' ').trim()}%`)
  const { data, error } = await q
  if (error) {
    if (missingTable(error.message)) return { entries: [] as ActivityEntry[], nextBefore: null, people: [] as { id: string; name: string }[] }
    throw new Error(error.message)
  }
  const rows = (data ?? []) as ActivityRow[]
  const entries = groupEntries(rows, false)
  const actors = [...new Set(rows.map(r => r.actor))]
  // Wszystkie osoby, które coś robiły w firmie (do filtra), nie tylko z tej strony
  const { data: who } = await db.from('company_activity_log').select('actor').eq('company_id', companyId).order('id', { ascending: false }).limit(2000)
  for (const w of who ?? []) if (!actors.includes(w.actor as string)) actors.push(w.actor as string)
  const names = await userNames(actors)
  return {
    entries,
    nextBefore: rows.length === 300 ? rows[rows.length - 1].id : null,
    people: actors.map(id => ({ id, name: names[id] ?? id })),
  }
}

export async function userNames(ids: string[]): Promise<Record<string, string>> {
  const clean = ids.filter(id => id && !id.startsWith('system'))
  if (!clean.length) return {}
  const { data } = await createServiceRoleClient().from('users').select('id, name, email').in('id', clean.slice(0, 500))
  const out: Record<string, string> = {}
  for (const u of data ?? []) out[String(u.id)] = String(u.name || u.email || u.id)
  return out
}

/** Czyszczenie historii sprzed daty (tylko właściciel; sprawdza trasa). Zostawia wpis, kto wyczyścił. */
export async function clearHistory(companyId: string, before: string) {
  const db = createServiceRoleClient()
  const { data, error } = await db.from('company_activity_log').delete().eq('company_id', companyId).lt('created_at', before).select('id')
  if (error) throw new Error(error.message)
  return data?.length ?? 0
}
