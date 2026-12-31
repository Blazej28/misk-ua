import { generateTextTracked } from '@/lib/ai/tracked'
import { normalizeGroups, type ProposalGroup } from './core'
import { SURVEY_TEXTS } from './texts'
import { AI_MODELS } from '@/lib/ai/models'

const MODELS = [process.env.SURVEY_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

/**
 * MISK-006 – AI łączy podobne propozycje użytkowników (pytania 6 i 7) w grupy potrzeb.
 * Do modelu idą tylko teksty odpowiedzi z krótkimi numerami (bez nazw firm i osób).
 */
export async function groupProposals(
  proposals: { id: string; user: string; text: string }[],
): Promise<{ groups: ProposalGroup[]; model: string | null }> {
  if (!proposals.length) return { groups: [], model: null }
  const short = proposals.map((p, i) => ({ ...p, n: `p${i + 1}` }))
  const byN = new Map(short.map(p => [p.n, p.id]))
  const list = short.map(p => `${p.n}: ${p.text.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n')
  const prompt = `Poniżej są propozycje użytkowników aplikacji księgowej MiSK (czego brakuje, jaki moduł chcieliby mieć). Odpowiedzi mogą być w różnych językach.
Połącz propozycje dotyczące tej samej potrzeby w grupy. Jedna propozycja = jedna grupa. Nazwy i opisy grup pisz w języku: ${SURVEY_TEXTS.locale}.
Odpowiedz WYŁĄCZNIE tablicą JSON (bez komentarzy, bez \`\`\`):
[{"label":"krótka nazwa potrzeby (do 8 słów)","summary":"jedno zdanie, czego chcą użytkownicy","ids":["p1","p4"]}]
Propozycje bez sensu (np. „nic”, „nie wiem”) pomiń.

${list}`
  for (const model of MODELS) {
    try {
      const { text } = await generateTextTracked(
        { source: 'value_survey_groups' },
        {
          model,
          abortSignal: AbortSignal.timeout(90_000),
          maxOutputTokens: 4_000,
          prompt,
        },
      )
      const m = text.match(/\[[\s\S]*\]/)
      if (!m) continue
      const raw = (JSON.parse(m[0]) as { ids?: unknown }[]).map(g => ({
        ...g,
        ids: (Array.isArray(g.ids) ? g.ids : []).map(x => byN.get(String(x))).filter(Boolean),
      }))
      return { groups: normalizeGroups(raw, proposals, SURVEY_TEXTS.admin.otherGroup), model }
    } catch (e) {
      console.error('[ankieta-wartosci] AI', model, e instanceof Error ? e.message : e)
    }
  }
  throw new Error('AI niedostępne')
}
