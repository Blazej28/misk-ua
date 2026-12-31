/**
 * Raport potrzeb klientów dla superadmina (/nimda/onboarding → „Potrzeby klientów”):
 * - ranking modułów „wkrótce” (ile firm chce, ilu AI poleciło, z jakich branż),
 * - potrzeby i problemy z wywiadu, wpisy „Czego jeszcze brakuje” i propozycje z ankiety wartości (MISK-006),
 *   które AI łączy w grupy (ranking wg liczby firm/osób).
 * Czysta logika (bez bazy) – testy w tests/onboarding-needs.test.ts; grupowanie AI w groupNeeds().
 */
import { normalizeGroups, type ProposalGroup } from '@/lib/value-survey/core'
import type { Proposal } from './rules'
import { isUpcomingKey, UPCOMING_MODULES, upcomingLabel } from './upcoming'

export type NeedSource = 'missing' | 'problem' | 'other' | 'survey'

export const NEED_SOURCE_LABEL: Record<NeedSource, string> = {
  missing: 'brakuje w programie (wywiad)',
  problem: 'problem klienta (wywiad)',
  other: '„Czego jeszcze brakuje”',
  survey: 'ankieta wartości',
}

export interface NeedItem {
  id: string
  /** Kto zgłosił: firma (onboarding) albo osoba (ankieta) – do liczenia „ile firm/osób”. */
  user: string
  text: string
  source: NeedSource
  companyId: string | null
  industry: string | null
}

export interface NeedsRow {
  company_id: string
  analysis: Proposal['analysis'] | null
  suggested_modules: Proposal | null
  module_wishes?: { keys?: string[]; other?: string | null } | null
}

/** Wszystkie potrzeby z onboardingu (i opcjonalnie z ankiety) jako lista do grupowania. */
export function collectNeeds(
  rows: NeedsRow[],
  survey: { id: string; user: string; text: string; companyId?: string | null }[] = [],
): NeedItem[] {
  const out: NeedItem[] = []
  const push = (
    id: string,
    user: string,
    text: string | null | undefined,
    source: NeedSource,
    companyId: string | null,
    industry: string | null,
  ) => {
    const t = (text ?? '').replace(/\s+/g, ' ').trim()
    if (t.length < 3) return
    out.push({ id, user, text: t.slice(0, 600), source, companyId, industry })
  }
  for (const r of rows) {
    const ind = r.analysis?.industryLabel ?? null
    ;(r.analysis?.missing ?? []).forEach((m, i) =>
      push(`${r.company_id}:m${i}`, r.company_id, m, 'missing', r.company_id, ind),
    )
    ;(r.analysis?.problems ?? []).forEach((p, i) =>
      push(`${r.company_id}:p${i}`, r.company_id, p, 'problem', r.company_id, ind),
    )
    push(`${r.company_id}:o`, r.company_id, r.module_wishes?.other, 'other', r.company_id, ind)
  }
  for (const s of survey) push(`s:${s.id}`, `u:${s.user}`, s.text, 'survey', s.companyId ?? null, null)
  return out
}

export interface UpcomingRank {
  key: string
  label: string
  /** Firmy, które zaznaczyły „Chcę ten moduł”. */
  wanted: number
  /** Firmy, którym AI lub reguły zaproponowały moduł. */
  proposed: number
  industries: { label: string; count: number }[]
  companyIds: string[]
  /** Moduł już działa: można napisać do firm, które o niego prosiły */
  live: boolean
}

/** Ranking modułów „wkrótce” i tych, o które klienci prosili, a już działają: najpierw najczęściej chciane. */
export function upcomingRanking(rows: NeedsRow[]): UpcomingRank[] {
  const keys = new Set([
    ...UPCOMING_MODULES.map(m => m.key),
    ...rows.flatMap(r => [...(r.module_wishes?.keys ?? []), ...(r.suggested_modules?.upcoming ?? []).map(u => u.key)]),
  ])
  return [...keys]
    .map(key => {
      const wantedRows = rows.filter(r => (r.module_wishes?.keys ?? []).includes(key))
      const proposed = rows.filter(r => (r.suggested_modules?.upcoming ?? []).some(u => u.key === key)).length
      const ind = new Map<string, number>()
      for (const r of wantedRows) {
        const l = r.analysis?.industryLabel ?? '–'
        ind.set(l, (ind.get(l) ?? 0) + 1)
      }
      return {
        key,
        label: upcomingLabel(key),
        live: !isUpcomingKey(key),
        wanted: wantedRows.length,
        proposed,
        industries: [...ind.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
        companyIds: wantedRows.map(r => r.company_id),
      }
    })
    .sort((a, b) => b.wanted - a.wanted || b.proposed - a.proposed || a.label.localeCompare(b.label, 'pl'))
}

export const OTHER_GROUP = 'Pozostałe'

/** Odpowiedź AI → grupy potrzeb (ta sama zasada co w ankiecie wartości: każda potrzeba w jednej grupie). */
export function normalizeNeedGroups(raw: unknown, items: NeedItem[]): ProposalGroup[] {
  return normalizeGroups(raw, items, OTHER_GROUP)
}

export function needsPrompt(items: NeedItem[]): { prompt: string; byN: Map<string, string> } {
  const short = items.map((p, i) => ({ ...p, n: `n${i + 1}` }))
  const byN = new Map(short.map(p => [p.n, p.id]))
  const list = short.map(p => `${p.n} [${p.source}${p.industry ? `, ${p.industry}` : ''}]: ${p.text}`).join('\n')
  const prompt = `Poniżej są potrzeby i problemy klientów aplikacji księgowej MiSK: z wywiadu przy rejestracji firmy (missing = brakuje w programie, problem = z czym się zmagają, other = wpisane własnymi słowami) i z ankiety (survey).
Połącz wpisy dotyczące tej samej potrzeby w grupy tak, żeby zespół mógł zaplanować nowe moduły (np. „Przechowalnia opon”, „Przypomnienia SMS dla klientów”). Jeden wpis = jedna grupa. Nazwy i opisy grup pisz po polsku.
Odpowiedz WYŁĄCZNIE tablicą JSON (bez komentarzy, bez \`\`\`):
[{"label":"krótka nazwa potrzeby lub modułu (do 8 słów)","summary":"jedno zdanie: czego potrzebują klienci i w jakich branżach","ids":["n1","n4"]}]
Wpisy bez treści (np. „nic”, „nie wiem”) pomiń.

${list}`
  return { prompt, byN }
}
