/**
 * Silnik uczenia MiSK – etap F: wiedza powiązana z przepisami (Accounting Intelligence 360, pkt 10).
 * Zmiana powiązanego przepisu wykryta przez kompendium (law_changes) oznacza wiedzę „do przeglądu”.
 * Nic nie zmienia się samo – ani wiedza, ani zatwierdzone rozliczenia.
 */

export interface LawLink {
  id: string
  act_eli: string
  /** „art. 86”; null = cały akt */
  unit: string | null
}

export interface LawChangeRow {
  id: string
  act_eli: string
  kind: 'nowelizacja' | 'tekst'
  effective_from: string | null
  units: { unit: string; change: string }[] | null
}

export const REVIEW_STATUS_LABEL: Record<string, string> = {
  do_przegladu: 'do przeglądu',
  aktualna: 'reguła aktualna',
  wymaga_zmiany: 'wymaga zmiany',
}

/** „Art. 86 (cz. 2)” → „art. 86”; spacje i wielkość liter bez znaczenia. */
export function normUnit(u: string | null | undefined): string {
  return String(u ?? '')
    .toLowerCase()
    .replace(/\s*\(cz\.\s*\d+\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Czy zmiana dotyczy powiązania. Powiązanie z całym aktem – każda zmiana aktu. Nowelizacja (bez listy artykułów,
 * bo znamy tylko akt zmieniający) – każde powiązanie z tym aktem. Nowe brzmienie – tylko gdy zmienił się,
 * doszedł albo został uchylony powiązany artykuł (także jego części: „art. 86” obejmuje „art. 86 (cz. 2)”).
 */
export function changeAffects(change: LawChangeRow, link: LawLink): boolean {
  if (change.act_eli !== link.act_eli) return false
  if (!link.unit) return true
  if (change.kind === 'nowelizacja') return true
  const target = normUnit(link.unit)
  return (change.units ?? []).some(u => normUnit(u.unit) === target)
}

/** Pary (zmiana, powiązanie) do oznaczenia „do przeglądu”. */
export function reviewsToFlag(changes: LawChangeRow[], links: LawLink[]): { law_change_id: string; link_id: string }[] {
  const out: { law_change_id: string; link_id: string }[] = []
  for (const c of changes)
    for (const l of links) if (changeAffects(c, l)) out.push({ law_change_id: c.id, link_id: l.id })
  return out
}
