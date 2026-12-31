import type { SupabaseClient } from '@supabase/supabase-js'
import { fpFsRates } from './rules'

/**
 * Potwierdzenie stawek FP i FS na rok przez administratora programu (legal_params, kind 'fp_fs'), gdy ustawa budżetowa
 * ukaże się w Dzienniku Ustaw. Odblokowuje plik KEDU i kwotę ZUS bez zmiany kodu (audyt 20.12.2026, AR5-N03).
 * Potwierdza stawkę wpisaną w programie; inna stawka w ustawie nadal wymaga zmiany w lib/legal/rules.ts.
 */
export interface FpFsConfirmation {
  /** publikacja, np. „Dz.U. 2027 poz. 62” */
  source: string
  at: string | null
}

/** „Dz.U. 2027 poz. 62” – rok i pozycja; null, gdy tekst nie wygląda na publikację. */
export function parseJournalRef(v: unknown): string | null {
  const m = String(v ?? '')
    .trim()
    .match(/^dz\.?\s*u\.?\s*(?:z\s*)?(\d{4})\s*(?:r\.?)?\s*,?\s*poz\.?\s*(\d{1,5})\.?$/i)
  return m ? `Dz.U. ${m[1]} poz. ${m[2]}` : null
}

export async function loadFpFsConfirmation(supabase: SupabaseClient, year: number): Promise<FpFsConfirmation | null> {
  const { data, error } = await supabase
    .from('legal_params')
    .select('values, updated_at')
    .eq('kind', 'fp_fs')
    .eq('year', year)
    .maybeSingle()
  // Awaria odczytu: brak potwierdzenia, czyli blokada zostaje
  if (error) return null
  const source = parseJournalRef((data?.values as { source?: unknown } | null)?.source)
  return source ? { source, at: (data?.updated_at as string | null) ?? null } : null
}

/** Czy stawka FP i FS na rok jest pewna: opublikowana (rejestr reguł) albo potwierdzona przez administratora. */
export async function fpFsConfirmed(supabase: SupabaseClient, year: number): Promise<boolean> {
  return fpFsRates(year).status === 'VERIFIED' || !!(await loadFpFsConfirmation(supabase, year))
}
