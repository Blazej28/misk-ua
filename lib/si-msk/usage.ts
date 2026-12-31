import type { SupabaseClient } from '@supabase/supabase-js'
import type { stepUsage } from '@/lib/ai/step-usage'
import { usageColumns, usageCostUsd } from '@/lib/si-msk/pricing'

/**
 * Zapis tokenów pytania do MiSKi (ai_assistant_usage), także odczytów i zapisów cache (przegląd architektury F-03).
 * Baza bez kolumn cache (przed migracją 337): zapis samych tokenów wejścia i wyjścia.
 * Koszt w USD z AI Gateway (cost_usd, migracja 338) – do strony „Koszt MiSK”.
 */
export async function saveUsageTokens(
  supabase: SupabaseClient,
  id: string,
  t: {
    input_tokens: number | null
    output_tokens: number | null
    cache_read_tokens: number | null
    cache_write_tokens: number | null
    /** Koszt w USD (usageCostUsd): z AI Gateway albo policzony z tokenów; pusty nie liczy się do limitu dziennego */
    cost_usd?: number | null
  },
): Promise<void> {
  const { error } = await supabase.from('ai_assistant_usage').update(t).eq('id', id)
  if (!error) return
  // Baza bez kolumny cost_usd (przed migracją 338)
  if (t.cost_usd !== undefined) {
    const { cost_usd: _c, ...rest } = t
    const { error: e2 } = await supabase.from('ai_assistant_usage').update(rest).eq('id', id)
    if (!e2) return
  }
  await supabase
    .from('ai_assistant_usage')
    .update({ input_tokens: t.input_tokens, output_tokens: t.output_tokens })
    .eq('id', id)
}

/** Pytanie bez odpowiedzi (błąd w trakcie): zużycie ukończonych kroków. Nie rzuca, żeby nie zasłonić pierwszego błędu. */
export async function saveStepUsage(
  supabase: SupabaseClient,
  id: string,
  model: string,
  done: ReturnType<typeof stepUsage>,
): Promise<void> {
  const totalUsage = done.total()
  if (!totalUsage) return
  await saveUsageTokens(supabase, id, {
    ...usageColumns(totalUsage),
    cost_usd: usageCostUsd(model, { steps: done.steps, totalUsage }),
  }).catch(e => console.error('[si-msk/usage] nie zapisano zużycia:', (e as Error).message))
}
