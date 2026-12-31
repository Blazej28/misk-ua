/**
 * Reguły dostawców: MiSKa uczy się z decyzji firmy.
 * Gdy człowiek co najmniej RULE_MIN_AGREEING razy z rzędu (ostatnie decyzje) dał fakturom jednego dostawcy
 * tę samą kategorię, następna faktura od niego dostaje ją od razu – bez pytania AI (szybciej i taniej).
 * Reguły firmy działają tylko w tej jednej firmie. Ręczna zmiana zawsze wygrywa (i staje się nową decyzją).
 * Wspólne wzorce MiSK (tabela miska_learned_patterns, funkcja miska_refresh_learned_patterns): tylko NIP dostawcy →
 * nazwa kategorii, gdy ≥3 firmy księgują go tak samo. Na razie tylko zbierane (analiza, przyszłe podpowiedzi), NIE wpisują
 * kategorii same; liczone co noc wyłącznie z istniejących firm, więc usunięta firma z nich znika. Własne reguły zawsze wygrywają.
 */

export const RULE_MIN_AGREEING = 2

export interface ManualDecision {
  sellerNip: string | null
  sellerName: string | null
  categoryId: string
}

/** Klucz dostawcy: identyfikator podatkowy (same cyfry), a bez niego nazwa. */
export function supplierKey(nip: string | null | undefined, name: string | null | undefined): string | null {
  const digits = (nip ?? '').replace(/\D/g, '')
  if (digits.length >= 8) return `nip:${digits}`
  const n = (name ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  return n ? `name:${n}` : null
}

/** Decyzje od najnowszej → dostawca → kategoria, gdy ostatnie RULE_MIN_AGREEING decyzji są zgodne. */
export function buildSupplierRules(decisions: ManualDecision[], min = RULE_MIN_AGREEING): Map<string, string> {
  const latest = new Map<string, string[]>()
  for (const d of decisions) {
    const key = supplierKey(d.sellerNip, d.sellerName)
    if (!key || !d.categoryId) continue
    const list = latest.get(key) ?? []
    if (list.length < min) {
      list.push(d.categoryId)
      latest.set(key, list)
    }
  }
  const rules = new Map<string, string>()
  for (const [key, list] of latest) {
    if (list.length === min && list.every(c => c === list[0])) rules.set(key, list[0])
  }
  return rules
}

export function ruleFor(
  rules: Map<string, string>,
  nip: string | null | undefined,
  name: string | null | undefined,
): string | null {
  const key = supplierKey(nip, name)
  return key ? (rules.get(key) ?? null) : null
}

export interface LearningEvent {
  source: string | null
  outcome: 'proposed' | 'confirmed' | 'corrected' | 'manual'
}

export interface LearningStats {
  proposed: number
  proposedByRule: number
  confirmed: number
  corrected: number
  manual: number
  /** Trafność: odsetek propozycji, których nikt nie poprawił (null bez propozycji) */
  pctAccurate: number | null
}

/** Statystyki uczenia z dziennika (propozycje i poprawki w okresie). */
export function learningStats(events: LearningEvent[]): LearningStats {
  const s: LearningStats = { proposed: 0, proposedByRule: 0, confirmed: 0, corrected: 0, manual: 0, pctAccurate: null }
  for (const e of events) {
    if (e.outcome === 'proposed') {
      s.proposed++
      if (e.source === 'rule' || e.source === 'global') s.proposedByRule++
    } else if (e.outcome === 'confirmed') s.confirmed++
    else if (e.outcome === 'corrected') s.corrected++
    else if (e.outcome === 'manual') s.manual++
  }
  if (s.proposed) s.pctAccurate = Math.round(Math.max(0, 1 - s.corrected / s.proposed) * 1000) / 10
  return s
}
