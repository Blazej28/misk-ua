/**
 * Cennik modeli AI używanych przez MiSKę – JEDYNE miejsce, w którym trzymamy ceny.
 * Ceny w USD za 1 mln tokenów (cennik Anthropic; Vercel AI Gateway nalicza tyle samo).
 * Przy zmianie cennika albo nowym modelu wystarczy poprawić tę tabelę: raport kosztów
 * w /nimda/koszt-miski liczy koszt z tokenów zapisanych przy każdym pytaniu, więc zmiana
 * działa także wstecz (dla starszych miesięcy liczy się wg aktualnej tabeli).
 *
 * Haiku 5.5: cena dotyczy zapytań do 100 tys. tokenów wejścia (powyżej Anthropic liczy 5×);
 * pytania do MiSKi są znacznie krótsze, więc stosujemy cenę podstawową.
 */
export interface ModelPrice {
  label: string
  /** USD za 1 mln tokenów wejścia */
  input: number
  /** USD za 1 mln tokenów wyjścia */
  output: number
  /** USD za 1 mln tokenów odczytanych z cache (domyślnie 10% ceny wejścia) */
  cacheRead?: number
}

/** Zapis do cache (5 min) kosztuje 1,25× ceny wejścia; zapis 1 h – 2× (liczymy 1,25×: zapisy 1 h są rzadkie). */
export const CACHE_WRITE_MULTIPLIER = 1.25

export const MODEL_PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5.5': { label: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
  'claude-sonnet-5.6': { label: 'Claude Sonnet 5.6', input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5.6': { label: 'Claude Opus 5.6', input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5.5': { label: 'Claude Sonnet 5.5', input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5.5': { label: 'Claude Opus 5.5', input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5': { label: 'Claude Sonnet 5', input: 2, output: 10 },
  'claude-sonnet-4.6': { label: 'Claude Sonnet 4.6', input: 3, output: 15 },
  'claude-haiku-4.5': { label: 'Claude Haiku 4.5', input: 1, output: 5 },
  'gemini-2.5-flash': { label: 'Gemini 2.5 Flash', input: 0.3, output: 2.5, cacheRead: 0.03 },
  /** Nagrania głosowe: wejście audio ma inną cenę niż tekst (model w bazie to „google/gemini-2.5-flash”) */
  'gemini-2.5-flash-audio': { label: 'Gemini 2.5 Flash (nagrania)', input: 1, output: 2.5 },
  'text-embedding-3-small': { label: 'OpenAI text-embedding-3-small (kompendium przepisów)', input: 0.02, output: 0 },
}

/**
 * Kurs USD/PLN, gdy NBP nie odpowie (raport normalnie bierze średni kurs NBP).
 * Można nadpisać zmienną MISKA_USD_PLN w Vercelu.
 */
export const FALLBACK_USD_PLN = Number(process.env.MISKA_USD_PLN) || 4.14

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

/**
 * Koszt w USD; null, gdy modelu nie ma w cenniku (raport pokaże to jako brak ceny).
 * `inputTokens` to całe wejście (razem z cache, jak w AI SDK); `cache` – ile z tego odczytano z cache
 * i ile zapisano do cache (przegląd architektury F-03). Bez `cache` całe wejście liczy się po pełnej cenie.
 */
export function costUsd(
  model: string | null | undefined,
  inputTokens: number,
  outputTokens: number,
  cache?: { read?: number | null; write?: number | null },
): number | null {
  const p = MODEL_PRICES[modelKey(model)]
  if (!p) return null
  const read = Math.max(0, Number(cache?.read ?? 0))
  const write = Math.max(0, Number(cache?.write ?? 0))
  const plain = Math.max(0, inputTokens - read - write)
  const readPrice = p.cacheRead ?? p.input * 0.1
  return (
    (plain * p.input + read * readPrice + write * p.input * CACHE_WRITE_MULTIPLIER + outputTokens * p.output) /
    1_000_000
  )
}

/** Model do wyceny: przepisywanie nagrań płacimy wg ceny wejścia audio. */
export const pricedModel = (model: string | null | undefined, source: string): string | null | undefined =>
  /_voice$/.test(source) && modelKey(model) === 'gemini-2.5-flash' ? 'gemini-2.5-flash-audio' : model

/** Tokeny z wyniku AI SDK (`result.totalUsage`) w kształcie kolumn ai_assistant_usage. */
export function usageColumns(
  u:
    | {
        inputTokens?: number | undefined
        outputTokens?: number | undefined
        inputTokenDetails?: { cacheReadTokens?: number | undefined; cacheWriteTokens?: number | undefined }
      }
    | undefined,
) {
  return {
    input_tokens: u?.inputTokens ?? null,
    output_tokens: u?.outputTokens ?? null,
    cache_read_tokens: u?.inputTokenDetails?.cacheReadTokens ?? null,
    cache_write_tokens: u?.inputTokenDetails?.cacheWriteTokens ?? null,
  }
}

/**
 * Faktyczny koszt w USD, który podał Vercel AI Gateway (providerMetadata.gateway.cost) – suma wszystkich kroków
 * wywołania (MiSKa robi do 4 kroków z narzędziami). null, gdy bramka nie podała kosztu albo choć jeden krok poszedł
 * wprost do Anthropic (wtedy liczymy całość z tokenów).
 */
export function gatewayCostUsd(result: {
  steps?: readonly { providerMetadata?: Record<string, Record<string, unknown> | undefined> | undefined }[]
  providerMetadata?: Record<string, Record<string, unknown> | undefined> | undefined
}): number | null {
  const metas = result.steps?.length ? result.steps.map(s => s.providerMetadata) : [result.providerMetadata]
  let sum = 0
  let found = false
  for (const m of metas) {
    if (m?.anthropic && !m.gateway) return null
    const raw = m?.gateway?.cost
    const n = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : NaN
    if (Number.isFinite(n) && n >= 0) {
      sum += n
      found = true
    }
  }
  return found ? Math.round(sum * 1_000_000) / 1_000_000 : null
}

/**
 * Koszt pytania do zapisu w cost_usd: podany przez bramkę, a gdy choć jeden krok poszedł wprost do Anthropic – policzony
 * z tokenów. Puste cost_usd nie liczyło się do dziennego limitu kosztu AI (ai_global_cost_usd_since), audyt 29.12.2026.
 */
export function usageCostUsd(
  model: string | null | undefined,
  result: Parameters<typeof gatewayCostUsd>[0] & { totalUsage?: Parameters<typeof usageColumns>[0] },
): number | null {
  const paid = gatewayCostUsd(result)
  if (paid !== null) return paid
  const u = usageColumns(result.totalUsage)
  if (u.input_tokens === null && u.output_tokens === null) return null
  const usd = costUsd(model, u.input_tokens ?? 0, u.output_tokens ?? 0, {
    read: u.cache_read_tokens,
    write: u.cache_write_tokens,
  })
  return usd === null ? null : Math.round(usd * 1_000_000) / 1_000_000
}
