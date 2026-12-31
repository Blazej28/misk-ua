/**
 * Zużycie z ukończonych kroków wywołania modelu. generateText podaje sumę dopiero na końcu, więc gdy wywołanie padnie
 * w trakcie (limit czasu, błąd kolejnego kroku, zły format odpowiedzi), koszt zrobionych kroków przepadał (audyt SEC-28).
 */
type Usage = {
  inputTokens?: number | undefined
  outputTokens?: number | undefined
  inputTokenDetails?: { cacheReadTokens?: number | undefined; cacheWriteTokens?: number | undefined }
}
export interface UsedStep {
  usage?: Usage
  providerMetadata?: Record<string, Record<string, unknown> | undefined> | undefined
}

export function stepUsage() {
  const steps: UsedStep[] = []
  const sum = (pick: (u: Usage) => number | undefined) => {
    const known = steps.map(s => (s.usage ? pick(s.usage) : undefined)).filter((n): n is number => n !== undefined)
    return known.length ? known.reduce((a, b) => a + b, 0) : undefined
  }
  return {
    steps,
    add: (s: UsedStep) => void steps.push(s),
    /** Suma zrobionych kroków; undefined = model nie ukończył żadnego. */
    total: (): Usage | undefined =>
      steps.length
        ? {
            inputTokens: sum(u => u.inputTokens),
            outputTokens: sum(u => u.outputTokens),
            inputTokenDetails: {
              cacheReadTokens: sum(u => u.inputTokenDetails?.cacheReadTokens),
              cacheWriteTokens: sum(u => u.inputTokenDetails?.cacheWriteTokens),
            },
          }
        : undefined,
  }
}
