import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Ostrzeżenia dla MiSKi: wiedza z otwartym przeglądem albo oznaczona „wymaga zmiany” po zmianie przepisu.
 * Klucz: id wiedzy, wartość: krótki opis.
 */
export async function lawWarningsFor(sb: SupabaseClient, knowledgeIds: string[]): Promise<Record<string, string>> {
  if (!knowledgeIds.length) return {}
  const { data: links } = await sb
    .from('accounting_knowledge_law_links')
    .select('id, knowledge_id, act_eli, unit')
    .in('knowledge_id', knowledgeIds.slice(0, 500))
  if (!links?.length) return {}
  const { data: reviews } = await sb
    .from('accounting_law_reviews')
    .select('link_id, status')
    .in(
      'link_id',
      links.map(l => l.id),
    )
    .in('status', ['do_przegladu', 'wymaga_zmiany'])
  const out: Record<string, string> = {}
  for (const r of reviews ?? []) {
    const l = links.find(x => x.id === r.link_id)
    if (!l?.knowledge_id) continue
    out[l.knowledge_id] =
      r.status === 'wymaga_zmiany'
        ? `przepis (${l.unit ?? 'akt'} ${l.act_eli}) zmienił się i reguła wymaga zmiany – nie stosuj jej bez księgowej`
        : `przepis (${l.unit ?? 'akt'} ${l.act_eli}) zmienił się, reguła czeka na przegląd – zaznacz niepewność`
  }
  return out
}
