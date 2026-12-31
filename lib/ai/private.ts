import { generateText as baseGenerateText } from 'ai'
import { directModel, isZdrUnavailable } from './direct'

export { isZdrUnavailable }

/**
 * Prywatność danych wysyłanych do modeli AI (RODO).
 *
 * Modele Claude idą wprost do API Anthropic, gdy jest ANTHROPIC_API_KEY (lib/ai/direct.ts): bez trenowania z warunków
 * komercyjnych, treść usuwana do 30 dni (ZDR tylko po osobnej umowie z Anthropic). Reszta i zapas idzie przez
 * Vercel AI Gateway z dwoma ustawieniami:
 * - zeroDataRetention: bramka kieruje zapytanie tylko do dostawców, którzy mają z Vercel umowę
 *   o niezapisywaniu danych (treść jest usuwana od razu po odpowiedzi),
 * - disallowPromptTraining: tylko do dostawców, którzy nie trenują modeli na naszych danych.
 * Docs: https://vercel.com/docs/ai-gateway/security-and-compliance/zdr
 *
 * Gdy bramka odrzuci ZDR (np. konto bez płatnego planu albo model bez dostawcy ZDR),
 * ponawiamy zapytanie bez ZDR, ale nadal z zakazem trenowania, i zapisujemy ostrzeżenie w logach.
 * AI_ZDR_STRICT=1 wyłącza to ponowienie (wtedy zapytanie po prostu się nie uda).
 */
export function aiPrivacyOptions(zdr = true) {
  return { gateway: { zeroDataRetention: zdr, disallowPromptTraining: true } }
}

type GenerateTextOptions = Parameters<typeof baseGenerateText>[0]

export function withAiPrivacy<T extends { providerOptions?: GenerateTextOptions['providerOptions'] }>(
  opts: T,
  zdr = true,
): T {
  const current = opts.providerOptions ?? {}
  const privacy = aiPrivacyOptions(zdr)
  return {
    ...opts,
    providerOptions: { ...current, gateway: { ...(current.gateway ?? {}), ...privacy.gateway } },
  }
}

/** Zapas tokenów na „myślenie” modelu (patrz withThinkingRoom). */
export const THINKING_ROOM = 4_000

/**
 * Modele Claude 5.x domyślnie najpierw myślą, a myślenie wlicza się do maxOutputTokens. Przy małym limicie zużywały go
 * w całości i zwracały pusty albo ucięty tekst. Limit w kodzie oznacza długość odpowiedzi, więc dokładamy zapas.
 */
export function withThinkingRoom<T extends { model?: unknown; maxOutputTokens?: number }>(opts: T): T {
  const model = typeof opts.model === 'string' ? opts.model : (opts.model as { modelId?: string } | undefined)?.modelId
  if (!opts.maxOutputTokens || !/claude-[a-z]+-5/.test(model ?? '')) return opts
  return { ...opts, maxOutputTokens: opts.maxOutputTokens + THINKING_ROOM }
}

export const generateText = (async (input: GenerateTextOptions) => {
  const opts = withThinkingRoom({ ...input, model: directModel(input.model) } as GenerateTextOptions)
  try {
    return await baseGenerateText(withAiPrivacy(opts))
  } catch (e) {
    if (process.env.AI_ZDR_STRICT === '1' || !isZdrUnavailable(e)) throw e
    console.warn(
      '[ai-privacy] ZDR niedostępne, ponawiam bez ZDR (nadal bez trenowania):',
      (e as Error).message?.slice(0, 200),
    )
    return baseGenerateText(withAiPrivacy(opts, false))
  }
}) as typeof baseGenerateText
