import { createAnthropic } from '@ai-sdk/anthropic'
import { gateway, type LanguageModel } from 'ai'

type LanguageModelV3 = ReturnType<ReturnType<typeof createAnthropic>>
type LanguageModelV3CallOptions = Parameters<LanguageModelV3['doGenerate']>[0]

/**
 * Modele Claude bezpośrednio z API Anthropic (jak w Garku), bez bramki Vercel AI Gateway.
 *
 * Działa, gdy w Vercelu jest ANTHROPIC_API_KEY; bez klucza wszystko idzie przez bramkę jak dotąd.
 * Inne modele (Gemini – nagrania, OpenAI – wektory kompendium i Centrum AI) zostają w bramce, bo Anthropic ich nie ma.
 *
 * Gdy Anthropic nie przyjmie zapytania z powodu konta albo awarii (klucz, środki, limit, błąd serwera), to samo
 * zapytanie idzie przez bramkę. Zapas działa dla pojedynczego kroku modelu, więc narzędzia MiSKi nie wykonają się 2 razy.
 */
const PREFIX = 'anthropic/'
const apiKey = () => process.env.ANTHROPIC_API_KEY?.trim() || undefined

/** „anthropic/claude-sonnet-5.5” (nazwa w bramce) → „claude-sonnet-5-5” (nazwa w API Anthropic). */
export const anthropicModelId = (name: string) => name.slice(PREFIX.length).replace(/\./g, '-')

export const usesDirectAnthropic = (model: unknown): model is string =>
  typeof model === 'string' && model.startsWith(PREFIX) && !!apiKey()

/** Czy po tym błędzie wysłać zapytanie przez bramkę: problem konta albo usługi, nie samego zapytania. */
export function shouldUseGateway(e: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return false
  const { statusCode, message } = (e ?? {}) as { statusCode?: number; message?: string }
  if (statusCode === undefined) return true
  if (statusCode === 400) return /credit balance|usage limits?/i.test(message ?? '')
  return [401, 402, 403, 404, 408, 409, 429].includes(statusCode) || statusCode >= 500
}

/** Czy błąd oznacza, że bramka nie może spełnić wymogu ZDR (a nie inny problem). */
export function isZdrUnavailable(e: unknown): boolean {
  const msg = `${(e as { message?: string })?.message ?? ''} ${JSON.stringify((e as { responseBody?: unknown })?.responseBody ?? '')}`
  return /no_zdr_providers_available|Zero Data Retention|\bZDR\b/i.test(msg)
}

/** Bramka włącza cache promptu sama (`caching: 'auto'`); w API Anthropic odpowiada temu cacheControl zapytania. */
function forAnthropic(o: LanguageModelV3CallOptions): LanguageModelV3CallOptions {
  if (o.providerOptions?.gateway?.caching !== 'auto') return o
  return {
    ...o,
    providerOptions: {
      ...o.providerOptions,
      anthropic: { cacheControl: { type: 'ephemeral' }, ...o.providerOptions.anthropic },
    },
  }
}

export function directModel(model: LanguageModel): LanguageModel {
  if (!usesDirectAnthropic(model)) return model
  const direct = createAnthropic({ apiKey: apiKey() })(anthropicModelId(model))
  const withBackup = async <T>(
    o: LanguageModelV3CallOptions,
    run: (m: LanguageModelV3, options: LanguageModelV3CallOptions) => PromiseLike<T>,
  ): Promise<T> => {
    try {
      return await run(direct, forAnthropic(o))
    } catch (e) {
      if (!shouldUseGateway(e, o.abortSignal)) throw e
      const { statusCode, message } = e as { statusCode?: number; message?: string }
      console.warn(
        `[ai-direct] Anthropic ${statusCode ?? 'brak połączenia'}, idzie przez bramkę:`,
        message?.slice(0, 200),
      )
      const backup = gateway(model) as LanguageModelV3
      try {
        return await run(backup, o)
      } catch (e2) {
        // Opus 5.6 nie działa z ZDR. Ponawiamy tu, a nie całe zapytanie, żeby narzędzia nie wykonały się 2 razy
        if (process.env.AI_ZDR_STRICT === '1' || !isZdrUnavailable(e2)) throw e2
        const gw = { ...o.providerOptions?.gateway, zeroDataRetention: false }
        return run(backup, { ...o, providerOptions: { ...o.providerOptions, gateway: gw } })
      }
    }
  }
  return {
    specificationVersion: 'v3',
    provider: 'anthropic',
    // nazwa jak w rejestrze modeli, żeby zapis zużycia i cennik nie zależały od drogi
    modelId: model,
    supportedUrls: direct.supportedUrls,
    doGenerate: o => withBackup(o, (m, options) => m.doGenerate(options)),
    doStream: o => withBackup(o, (m, options) => m.doStream(options)),
  } satisfies LanguageModelV3
}

/**
 * Wyszukiwarka w sieci tylko na podanych stronach: z kluczem Anthropic – wyszukiwarka Claude,
 * przez bramkę – Perplexity.
 */
export function officialSearchTool(model: string, domains: readonly string[]) {
  if (!usesDirectAnthropic(model))
    return gateway.tools.perplexitySearch({ searchDomainFilter: [...domains], maxResults: 5, country: 'UA' })
  return createAnthropic({ apiKey: apiKey() }).tools.webSearch_20260209({
    maxUses: 2,
    // sama końcówka „gov.pl” to domena zbiorcza, a wyszukiwarka przyjmuje adresy stron
    allowedDomains: domains.map(d => (d === 'gov.pl' ? 'www.gov.pl' : d)),
    // bez uruchamiania kodu po stronie Anthropic
    allowedCallers: ['direct'],
  })
}
