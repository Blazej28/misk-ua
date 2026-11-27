/**
 * Cennik modeli AI używanych przez MiSKĘ – JEDYNE miejsce, w którym trzymamy ceny.
 * Ceny w USD za 1 mln tokenów (cennik Anthropic; Vercel AI Gateway nalicza tyle samo).
 * Przy zmianie cennika albo nowym modelu wystarczy poprawić tę tabelę: raport kosztów
 * w /nimda/koszt-miski liczy koszt z tokenów zapisanych przy każdym pytaniu, więc zmiana
 * działa także wstecz (dla starszych miesięcy liczy się wg aktualnej tabeli).
 *
 * Haiku 5.5: cena dotyczy zapytań do 100 tys. tokenów wejścia (powyżej Anthropic liczy 5×);
 * pytania do MiSKI są znacznie krótsze, więc stosujemy cenę podstawową.
 */
export interface ModelPrice {
  label: string
  /** USD za 1 mln tokenów wejścia */
  input: number
  /** USD za 1 mln tokenów wyjścia */
  output: number
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5.5': { label: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
  'claude-sonnet-5.5': { label: 'Claude Sonnet 5.5', input: 2, output: 10 },
  'claude-opus-5.5': { label: 'Claude Opus 5.5', input: 4, output: 20 },
  'claude-sonnet-5': { label: 'Claude Sonnet 5', input: 2, output: 10 },
  'claude-sonnet-4.6': { label: 'Claude Sonnet 4.6', input: 3, output: 15 },
  'claude-haiku-4.5': { label: 'Claude Haiku 4.5', input: 1, output: 5 },
}

/**
 * Kurs USD/PLN, gdy NBP nie odpowie (raport normalnie bierze średni kurs NBP).
 * Można nadpisać zmienną MISKA_USD_PLN w Vercelu.
 */
export const FALLBACK_USD_PLN = Number(process.env.MISKA_USD_PLN) || 3.65

/** „anthropic/claude-haiku-5.5”, „claude-haiku-5-5” → „claude-haiku-5.5” */
export function modelKey(model: string | null | undefined): string {
  if (!model) return 'nieznany'
  const bare = model.trim().toLowerCase().split('/').pop() ?? ''
  return bare.replace(/-\d{8}$/, '').replace(/(\d)-(\d)/g, '$1.$2')
}

export function modelLabel(model: string | null | undefined): string {
  const k = modelKey(model)
  return MODEL_PRICES[k]?.label ?? k
}

/** Koszt w USD; null, gdy modelu nie ma w cenniku (raport pokaże to jako brak ceny). */
export function costUsd(model: string | null | undefined, inputTokens: number, outputTokens: number): number | null {
  const p = MODEL_PRICES[modelKey(model)]
  if (!p) return null
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000
}
