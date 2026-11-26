import { generateText as baseGenerateText } from 'ai'

/**
 * Prywatność danych wysyłanych do modeli AI (RODO).
 *
 * Każde wywołanie AI w aplikacji idzie przez Vercel AI Gateway z dwoma ustawieniami:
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

export function withAiPrivacy<T extends { providerOptions?: GenerateTextOptions['providerOptions'] }>(opts: T, zdr = true): T {
  const current = opts.providerOptions ?? {}
  const privacy = aiPrivacyOptions(zdr)
  return {
    ...opts,
    providerOptions: { ...current, gateway: { ...(current.gateway ?? {}), ...privacy.gateway } },
  }
}

/** Czy błąd oznacza, że bramka nie może spełnić wymogu ZDR (a nie inny problem). */
export function isZdrUnavailable(e: unknown): boolean {
  const msg = `${(e as { message?: string })?.message ?? ''} ${JSON.stringify((e as { responseBody?: unknown })?.responseBody ?? '')}`
  return /no_zdr_providers_available|Zero Data Retention|\bZDR\b/i.test(msg)
}

export const generateText = (async (opts: GenerateTextOptions) => {
  try {
    return await baseGenerateText(withAiPrivacy(opts))
  } catch (e) {
    if (process.env.AI_ZDR_STRICT === '1' || !isZdrUnavailable(e)) throw e
    console.warn('[ai-privacy] ZDR niedostępne, ponawiam bez ZDR (nadal bez trenowania):', (e as Error).message?.slice(0, 200))
    return baseGenerateText(withAiPrivacy(opts, false))
  }
}) as typeof baseGenerateText
