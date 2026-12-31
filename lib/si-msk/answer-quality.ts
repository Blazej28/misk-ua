import type { SupabaseClient } from '@supabase/supabase-js'
import type { qualityFields } from './answer-quality-core'

/** Brak kolumny w bazie (migracja 217 jeszcze nieuruchomiona) – PostgREST / Postgres. */
const MISSING_COLUMN = new Set(['PGRST204', '42703'])

/**
 * Zapis odpowiedzi MiSKi w rejestrze (ai_assistant_answers) razem z polami skuteczności
 * (źródło kod/model, kategoria, status weryfikacji). Bez migracji 217 zapisuje jak dawniej – odpowiedź się nie gubi.
 */
export async function insertAiAnswer(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
  quality: ReturnType<typeof qualityFields> | null,
): Promise<{ id: string | null; error: { code?: string } | null }> {
  let res = await supabase
    .from('ai_assistant_answers')
    .insert({ ...row, ...(quality ?? {}) })
    .select('id')
    .single()
  if (res.error && quality && MISSING_COLUMN.has(res.error.code)) {
    res = await supabase.from('ai_assistant_answers').insert(row).select('id').single()
  }
  return { id: (res.data?.id as string | undefined) ?? null, error: res.error }
}
