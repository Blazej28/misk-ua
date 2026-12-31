import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Propozycje stawek robocizny (wypłata pracowników za j.m.) dla pozycji cennika, które jej nie mają.
 * Wynik zapisuje się jako propozycja (cost_labor_proposal = true) i jest pokazywany na czerwono do zatwierdzenia.
 */

const MODELS = [process.env.OFFER_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

export interface LaborItem {
  id: string
  name: string
  unit: string
  category?: string | null
}
export interface LaborProposal {
  id: string
  labor: number
  note: string
}

export function laborPrompt(items: LaborItem[], examples: { name: string; unit: string; labor: number }[]): string {
  return [
    'Jesteś kosztorysantem firmy wykonawczej w Polsce (roboty wykończeniowe i budowlane). Dla każdej pozycji podaj typową stawkę ROBOCIZNY',
    'za jednostkę miary: ile firma płaci pracownikom/podwykonawcy za wykonanie (netto, PLN, bez materiałów, bez narzutów i zysku firmy).',
    'Opieraj się na aktualnych stawkach rynkowych w Polsce (2026). Jeśli firma ma już stawki dla podobnych prac, trzymaj się ich poziomu.',
    '',
    'STAWKI FIRMY (dla porównania):',
    ...(examples.length ? examples.slice(0, 40).map(e => `- ${e.name} [${e.unit}]: ${e.labor} грн`) : ['(brak)']),
    '',
    'POZYCJE DO WYCENY:',
    ...items.map(i => `- id=${i.id} | ${i.name} [${i.unit}]${i.category ? ` (${i.category})` : ''}`),
    '',
    'Odpowiedz wyłącznie JSON: {"items":[{"id":"…","labor":123.45,"note":"krótko: zakres stawek rynkowych i założenia"}]}',
  ].join('\n')
}

export function parseLabor(text: string, ids: Set<string>): LaborProposal[] {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return []
  try {
    const raw = JSON.parse(m[0]) as { items?: { id?: unknown; labor?: unknown; note?: unknown }[] }
    return (raw.items ?? [])
      .filter(
        r =>
          typeof r.id === 'string' && ids.has(r.id) && typeof r.labor === 'number' && r.labor >= 0 && r.labor < 100_000,
      )
      .map(r => ({
        id: r.id as string,
        labor: Math.round((r.labor as number) * 100) / 100,
        note: `Propozycja AI: ${typeof r.note === 'string' ? r.note.slice(0, 400) : 'typowa stawka rynkowa'}. Sprawdź.`,
      }))
  } catch {
    return []
  }
}

export async function proposeLabor(
  companyId: string,
  items: LaborItem[],
  examples: { name: string; unit: string; labor: number }[],
): Promise<LaborProposal[] | { error: string }> {
  if (!items.length) return []
  const ids = new Set(items.map(i => i.id))
  for (const model of MODELS) {
    try {
      await assertAiBudget(companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(60_000),
        maxOutputTokens: 3_000,
        prompt: laborPrompt(items, examples),
      })
      await recordAiTokens({ companyId, source: 'offers', model: String(model), usage })
      const out = parseLabor(text, ids)
      if (out.length) return out
    } catch (e) {
      console.error('[labor-ai]', model, e instanceof Error ? e.message : e)
    }
  }
  return { error: 'AI nie zaproponowało stawek. Spróbuj ponownie.' }
}
