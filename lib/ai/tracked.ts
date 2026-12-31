import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { assertAiBudget, reserveUserAi } from '@/lib/ai/budget'
import { stepUsage } from '@/lib/ai/step-usage'

/**
 * generateText (z ochroną prywatności z lib/ai/private.ts) + zapis zużycia tokenów w ai_token_usage
 * (przegląd architektury F-09: 13 funkcji AI nie zapisywało zużycia, więc koszt AI na firmę był niepełny).
 * `companyId` null = koszt osoby `userId` (limit AI_USER_DAILY_USD), a bez niej koszt platformy (np. tłumaczenia, ankiety, rejestracja przed założeniem firmy).
 * Gdy wywołanie zawiedzie w trakcie, zapisujemy zużycie ukończonych kroków (SEC-28).
 */
export async function generateTextTracked(
  meta: { source: string; companyId?: string | null; userId?: string | null },
  opts: Parameters<typeof generateText>[0],
): ReturnType<typeof generateText> {
  // Dzienny limit AI firmy – przed wywołaniem modelu
  await assertAiBudget(meta.companyId)
  // Bez firmy: limit osoby (konto prywatne, Pisma do urzędów, Kompendium)
  const release = !meta.companyId && meta.userId ? await reserveUserAi(meta.userId, meta.source) : null
  const model = typeof opts.model === 'string' ? opts.model : (opts.model as { modelId?: string } | undefined)?.modelId
  const record = (usage: Parameters<typeof recordAiTokens>[0]['usage']) =>
    recordAiTokens({
      companyId: meta.companyId ?? null,
      userId: meta.userId ?? null,
      source: meta.source,
      model: model ?? null,
      usage,
    })
  const used = stepUsage()
  const counted: Parameters<typeof generateText>[0] = {
    ...opts,
    onStepFinish: async step => {
      used.add(step)
      await opts.onStepFinish?.(step)
    },
  }
  const run = async () => {
    try {
      return await generateText(counted)
    } catch (e) {
      if (used.steps.length) await record(used.total())
      throw e
    }
  }
  try {
    const result = await run()
    await record(result.totalUsage ?? result.usage)
    return result
  } finally {
    await release?.()
  }
}
