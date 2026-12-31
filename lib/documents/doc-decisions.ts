import { DOC_ACTIONS, plain, type DocAction, type DocKind } from './next-actions-core'

/**
 * MiSKa uczy się, co firma robi z dokumentami („Co z tym zrobić?”).
 * Każdy wybór akcji zapisujemy z kluczami dokumentu (nadawca maila, kontrahent, rodzaj).
 * Gdy dwie ostatnie decyzje dla tego samego klucza są zgodne, MiSKa proponuje tę akcję na pierwszym miejscu
 * (a przy polisie / projekcie także ten sam cel). Działa tylko w obrębie jednej firmy. Bez AI.
 */

export const DECISION_MIN_AGREEING = 2

export interface DocDecision {
  keys: string[]
  action: string
  target_id: string | null
  created_at: string
}

export interface Learned {
  action: DocAction
  /** Polisa / projekt z dwóch zgodnych decyzji (gdy był ten sam) */
  targetId: string | null
  /** Klucz, z którego wynika (sender:…, party:…, kind:…) */
  key: string
}

/** Adres e-mail z tekstu nadawcy („Jan Kowalski <jan@firma.pl>” → jan@firma.pl). */
export function emailIn(text: string): string | null {
  const m = text.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/)
  return m ? m[0] : null
}

/** Klucze dokumentu od najdokładniejszego: nadawca maila + rodzaj, kontrahent + rodzaj, sam rodzaj. */
export function decisionKeys(input: {
  kind: DocKind
  confident: boolean
  texts?: (string | null | undefined)[]
  counterparty?: string | null
}): string[] {
  const keys: string[] = []
  const k = input.confident ? input.kind : 'other'
  const sender = (input.texts ?? []).map(t => emailIn(t ?? '')).find(Boolean)
  if (sender) keys.push(`sender:${sender}|${k}`)
  const party = plain(input.counterparty ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (party.length >= 3) keys.push(`party:${party.slice(0, 80)}|${k}`)
  if (input.confident && input.kind !== 'other') keys.push(`kind:${input.kind}`)
  return keys
}

const isAction = (a: string): a is DocAction => (DOC_ACTIONS as readonly string[]).includes(a)

/**
 * Wyuczona akcja dla dokumentu: dla pierwszego klucza (od najdokładniejszego), który ma co najmniej 2 decyzje,
 * dwie najnowsze muszą być zgodne. decisions – dowolna kolejność.
 */
export function learnedFor(keys: string[], decisions: DocDecision[]): Learned | null {
  const sorted = [...decisions].sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const key of keys) {
    const last = sorted.filter(d => d.keys.includes(key)).slice(0, DECISION_MIN_AGREEING)
    if (last.length < DECISION_MIN_AGREEING) continue
    const action = last[0].action
    if (!isAction(action) || !last.every(d => d.action === action)) return null
    const t = last[0].target_id
    return { action, targetId: t && last.every(d => d.target_id === t) ? t : null, key }
  }
  return null
}

/** Wyuczona akcja (wspólna dla wybranych dokumentów) na pierwsze miejsce propozycji MiSKi. */
export function applyLearned(
  ranked: { top: DocAction[]; rest: DocAction[] },
  learned: (DocAction | null | undefined)[],
): { top: DocAction[]; rest: DocAction[]; learned: DocAction | null } {
  const set = [...new Set(learned)]
  const a = set.length === 1 ? set[0] : null
  if (!a || (!ranked.top.includes(a) && !ranked.rest.includes(a))) return { ...ranked, learned: null }
  const all = [...ranked.top, ...ranked.rest]
  const top = [a, ...ranked.top.filter(x => x !== a)].slice(0, 3)
  return { top, rest: all.filter(x => !top.includes(x)), learned: a }
}
