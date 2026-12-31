import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AT, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { cardText } from '@/lib/si-msk/pending-writes-core'
import { prepareAndRun, withTarget, type TargetedWrite } from '@/lib/si-msk/pending-target'
import { logEntriesFor, logText, type MiskaLogEntry, type MiskaUndo } from '@/lib/si-msk/action-log-core'

/** Etap 10: zapis i odczyt dziennika działań MiSKi (miska_action_log). Błędy zapisu nie psują odpowiedzi. */
export async function logAction(
  db: SupabaseClient,
  userId: string,
  e: { label: string; undo: MiskaUndo | null; companyId: string | null },
) {
  await db
    .from('miska_action_log')
    .insert({ user_id: userId, company_id: e.companyId, label: e.label.slice(0, 300), undo: e.undo })
}

export async function logServerActions(db: SupabaseClient, userId: string, actions: MiskaAssistantAction[]) {
  const rows = logEntriesFor(actions, {
    reminder: (text, when) => `⏰ ${AT.reminderSaved(when)} – ${text}`,
    switched: AT.switchedCompany,
  })
  if (!rows.length) return
  await db
    .from('miska_action_log')
    .insert(rows.map(e => ({ user_id: userId, company_id: e.companyId, label: e.label.slice(0, 300), undo: e.undo })))
}

export async function listLog(db: SupabaseClient, userId: string, limit = 30): Promise<MiskaLogEntry[]> {
  const since = new Date(Date.now() - 14 * 86400000).toISOString()
  const { data, error } = await db
    .from('miska_action_log')
    .select('id, label, undo, undone_at, created_at, company_id')
    .eq('user_id', userId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) return []
  return (data ?? []) as MiskaLogEntry[]
}

export async function markUndone(db: SupabaseClient, userId: string, id: string) {
  await db
    .from('miska_action_log')
    .update({ undone_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .is('undone_at', null)
}

export function actionLogTool(o: { supabase: SupabaseClient; userId: string; actions: MiskaAssistantAction[] }) {
  const push = (e: MiskaLogEntry) => {
    o.actions.push({ type: 'log-undo', id: e.id, label: e.label, undo: e.undo! })
    return { ok: true, cofam: e.label, uwaga: 'Cofam w przeglądarce. Powiedz jednym zdaniem.' }
  }
  const problem = (e: MiskaLogEntry | undefined) =>
    !e
      ? { ok: false, blad: 'Nie ma takiej pozycji w dzienniku.' }
      : e.undone_at
        ? { ok: false, blad: 'To działanie jest już cofnięte.' }
        : !e.undo
          ? { ok: false, blad: 'Tego działania nie da się cofnąć (np. wysłany mail).' }
          : null
  type Args = { akcja: 'lista' | 'cofnij'; nr?: number | null }
  // Numer z listy zmienia się z każdym nowym działaniem, więc przed pytaniem zamieniamy go na konkretny wpis (SEC-11)
  const write: TargetedWrite<Args> = {
    prepare: async ({ nr }) => {
      const rows = await listLog(o.supabase, o.userId)
      const pick = nr ? rows[nr - 1] : rows.find(r => r.undo && !r.undone_at)
      const bad = problem(pick)
      return bad
        ? { result: bad }
        : { question: AT.pw.logUndoEntry(cardText(pick!.label, 200)), target: { id: pick!.id } }
    },
    runTarget: async (_a, target) => {
      // „Cofnij” dotyczy tylko własnych wpisów tej osoby
      const { data } = await o.supabase
        .from('miska_action_log')
        .select('id, label, undo, undone_at, created_at, company_id')
        .eq('id', String(target.id))
        .eq('user_id', o.userId)
        .maybeSingle()
      const e = (data as MiskaLogEntry | null) ?? undefined
      return problem(e) ?? push(e!)
    },
  }
  const base = tool({
    description:
      'Dziennik działań MiSKi (ostatnie 14 dni): „co dziś zrobiłaś?”, „co zmieniłaś?” – akcja „lista”. „Cofnij to”, „cofnij ostatnie”, „cofnij punkt 3” – akcja „cofnij” z numerem z listy (1 = najnowsze); ' +
      'cofnięcie robi przeglądarka (te same uprawnienia co osoba). Wysłanych maili nie da się cofnąć.',
    inputSchema: z.object({
      akcja: z.enum(['lista', 'cofnij']),
      nr: z.number().int().min(1).max(30).optional().nullable(),
    }),
    execute: async (a: Args): Promise<unknown> =>
      a.akcja === 'lista' ? logText(await listLog(o.supabase, o.userId), REMINDER_TZ) : prepareAndRun(write, a),
  })
  return withTarget(base, write)
}
