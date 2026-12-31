/**
 * Silnik uczenia MiSK – etap D: konflikty decyzji księgowych (Accounting Intelligence 360, pkt 6).
 *
 * Konflikt = w tej samej regule i rodzaju przypadku obowiązujące decyzje różnych firm się różnią
 * (np. jedna księgowa zatwierdziła, inna odrzuciła). Program NIE wybiera większości: strony są zawsze w stałej
 * kolejności (Zatwierdź, Popraw, Odrzuć), bez rankingu liczby głosów. Obie decyzje zostają w rejestrze,
 * a dopóki konflikt nie jest rozstrzygnięty przez specjalistę, reguła nie przechodzi do wiedzy dla wszystkich firm.
 */

export const CONFLICT_DECISIONS = ['zatwierdz', 'popraw', 'odrzuc'] as const
type ConflictDecision = (typeof CONFLICT_DECISIONS)[number]

export const RESOLUTION_LABEL: Record<string, string> = {
  rozne_konteksty: 'Obie poprawne – różne konteksty (warunek rozróżnia przypadki)',
  jedna_poprawna: 'Poprawna jest jedna decyzja',
  zmiana_prawa: 'Różnica wynika ze zmiany przepisów',
}

export const CONFLICT_ACTION_LABEL: Record<string, string> = {
  wykryty: 'wykryty',
  uwaga: 'uwaga',
  rozstrzygniety: 'rozstrzygnięty',
  ponownie_otwarty: 'ponownie otwarty',
}

export interface ConflictDecisionRow {
  id: string
  company_id: string
  area: string
  rule_code: string | null
  case_type: string | null
  decision: string
  legal_basis?: string | null
  law_version?: string | null
  exceptions?: string | null
  business_context?: Record<string, unknown> | null
  decided_at: string
}

export interface ConflictSide {
  decision: ConflictDecision
  decisions: number
  companies: number
  decision_ids: string[]
  legal_bases: string[]
  law_versions: string[]
  exceptions: string[]
  first_at: string
  last_at: string
}

export interface DetectedConflict {
  key: string
  area: string
  rule_code: string | null
  case_type: string | null
  sides: ConflictSide[]
  /** pola kontekstu biznesowego / polityki rachunkowości, które mają różne wartości po różnych stronach */
  context_differences: string[]
}

export const conflictKey = (d: { area: string; rule_code: string | null; case_type: string | null }) =>
  `${d.area}|${d.rule_code ?? ''}|${d.case_type ?? ''}`

const uniq = (a: (string | null | undefined)[]) => [...new Set(a.map(v => (v ?? '').trim()).filter(Boolean))].sort()

export function detectConflicts(rows: ConflictDecisionRow[]): DetectedConflict[] {
  const groups = new Map<string, ConflictDecisionRow[]>()
  for (const r of rows) {
    if (!r.rule_code && !r.case_type) continue // bez reguły i rodzaju przypadku nie wiadomo, czy to ta sama sprawa
    if (!(CONFLICT_DECISIONS as readonly string[]).includes(r.decision)) continue
    const k = conflictKey(r)
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const out: DetectedConflict[] = []
  for (const [key, list] of groups) {
    const sides = CONFLICT_DECISIONS.map(dv => {
      const ds = list.filter(r => r.decision === dv)
      if (!ds.length) return null
      const dates = ds.map(d => d.decided_at).sort()
      return {
        decision: dv,
        decisions: ds.length,
        companies: new Set(ds.map(d => d.company_id)).size,
        decision_ids: ds.map(d => d.id),
        legal_bases: uniq(ds.map(d => d.legal_basis)),
        law_versions: uniq(ds.map(d => d.law_version)),
        exceptions: uniq(ds.map(d => d.exceptions)),
        first_at: dates[0],
        last_at: dates[dates.length - 1],
      } satisfies ConflictSide
    }).filter((s): s is ConflictSide => s != null)
    if (sides.length < 2) continue
    // konflikt dotyczy różnych firm – rozbieżność w jednej firmie to korekta, nie spór
    if (new Set(list.map(r => r.company_id)).size < 2) continue
    const ctxKeys = new Set<string>()
    for (const r of list) for (const k of Object.keys(r.business_context ?? {})) ctxKeys.add(k)
    const diffs = [...ctxKeys]
      .filter(k => {
        const per = sides.map(
          s =>
            new Set(
              list
                .filter(r => r.decision === s.decision)
                .map(r => JSON.stringify((r.business_context ?? {})[k] ?? null)),
            ),
        )
        // różnica, gdy zbiory wartości stron są rozłączne
        return per.some((a, i) => per.some((b, j) => i < j && [...a].every(v => !b.has(v))))
      })
      .sort()
    out.push({
      key,
      area: list[0].area,
      rule_code: list[0].rule_code,
      case_type: list[0].case_type,
      sides,
      context_differences: diffs,
    })
  }
  return out.sort((a, b) => a.key.localeCompare(b.key))
}

export interface ConflictEventRow {
  conflict_key: string
  action: string
  resolution: string | null
  chosen_decision: string | null
  condition: string | null
  created_at: string
}

export interface ConflictState {
  open: boolean
  resolution: string | null
  chosen_decision: string | null
  condition: string | null
}

/** Stan konfliktu z dziennika (ostatnie zdarzenie). Brak zdarzeń przy wykrytym konflikcie = otwarty. */
export function conflictState(events: ConflictEventRow[], key: string): ConflictState {
  const ev = events.filter(e => e.conflict_key === key).sort((a, b) => a.created_at.localeCompare(b.created_at))
  const resolved = [...ev].reverse().find(e => e.action === 'rozstrzygniety' || e.action === 'ponownie_otwarty')
  if (resolved?.action === 'rozstrzygniety')
    return {
      open: false,
      resolution: resolved.resolution,
      chosen_decision: resolved.chosen_decision,
      condition: resolved.condition,
    }
  return { open: true, resolution: null, chosen_decision: null, condition: null }
}

/**
 * Czy decyzje o danej wartości mogą być dowodem dla wiedzy wspólnej. Sporna reguła nie przechodzi dalej:
 * otwarty konflikt blokuje wszystkie strony; „jedna poprawna” przepuszcza tylko wskazaną stronę.
 */
export function conflictAllows(
  state: ConflictState | null,
  decision: string,
): { ok: boolean; reason?: string; condition?: string } {
  if (!state) return { ok: true }
  if (state.open) return { ok: false, reason: 'Sporna reguła – najpierw rozstrzygnij konflikt decyzji' }
  if (state.resolution === 'jedna_poprawna' && state.chosen_decision !== decision)
    return { ok: false, reason: 'Konflikt rozstrzygnięty na korzyść innej decyzji' }
  if (state.resolution === 'rozne_konteksty' && state.condition) return { ok: true, condition: state.condition }
  return { ok: true }
}
