import { generateTextTracked } from '@/lib/ai/tracked'
import type { ProposalGroup } from '@/lib/value-survey/core'
import { needsPrompt, normalizeNeedGroups, type NeedItem } from './needs'
import { AI_MODELS } from '@/lib/ai/models'

const MODELS = [process.env.ONBOARDING_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

/** AI łączy podobne potrzeby klientów w grupy. Do modelu idą tylko teksty potrzeb z krótkimi numerami (bez nazw firm). */
export async function groupNeeds(items: NeedItem[]): Promise<{ groups: ProposalGroup[]; model: string | null }> {
  if (!items.length) return { groups: [], model: null }
  const { prompt, byN } = needsPrompt(items)
  for (const model of MODELS) {
    try {
      const { text } = await generateTextTracked(
        { source: 'onboarding_needs' },
        {
          model,
          abortSignal: AbortSignal.timeout(100_000),
          maxOutputTokens: 6_000,
          prompt,
        },
      )
      const m = text.match(/\[[\s\S]*\]/)
      if (!m) continue
      const raw = (JSON.parse(m[0]) as { ids?: unknown }[]).map(g => ({
        ...g,
        ids: (Array.isArray(g.ids) ? g.ids : []).map(x => byN.get(String(x))).filter(Boolean),
      }))
      return { groups: normalizeNeedGroups(raw, items), model }
    } catch (e) {
      console.error('[onboarding-needs] AI', model, e instanceof Error ? e.message : e)
    }
  }
  throw new Error('AI niedostępne')
}
