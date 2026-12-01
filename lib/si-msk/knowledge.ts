import type { SupabaseClient } from '@supabase/supabase-js'

/** Ile wpisów wiedzy i znaków trafia do promptu MiSKI (najnowsze pierwsze). */
export const KNOWLEDGE_LIMITS = { entries: 80, chars: 24_000 }

export interface KnowledgeEntry {
  question: string
  answer: string
  company_id: string | null
}

const clean = (s: string, max: number) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, max)

/** Blok wiedzy do promptu: „P: … / O: …”, wpisy firmy przed ogólnymi, w limicie znaków. */
export function knowledgeBlock(entries: KnowledgeEntry[]): string {
  const sorted = [...entries.filter(e => e.company_id), ...entries.filter(e => !e.company_id)]
  const parts: string[] = []
  let used = 0
  for (const e of sorted.slice(0, KNOWLEDGE_LIMITS.entries)) {
    const part = `P: ${clean(e.question, 1000)}\nO: ${clean(e.answer, 4000)}`
    if (used + part.length > KNOWLEDGE_LIMITS.chars) break
    parts.push(part)
    used += part.length + 2
  }
  return parts.join('\n\n')
}

/** Wiedza MiSKI dla firmy: wpisy ogólne + tej firmy. Błąd bazy (np. brak tabeli) = pusta wiedza. */
export async function loadKnowledge(supabase: SupabaseClient, companyId: string): Promise<string> {
  try {
    const { data, error } = await supabase
      .from('miska_knowledge')
      .select('question, answer, company_id')
      .eq('active', true)
      .or(`company_id.is.null,company_id.eq.${companyId.replace(/[^\w-]/g, '')}`)
      .order('created_at', { ascending: false })
      .limit(KNOWLEDGE_LIMITS.entries)
    if (error || !data) return ''
    return knowledgeBlock(data as KnowledgeEntry[])
  } catch {
    return ''
  }
}
