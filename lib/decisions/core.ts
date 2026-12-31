/**
 * Silnik uczenia MiSK – etap A: centralny rejestr decyzji księgowych (tabela accounting_decisions, migracje 403–404).
 *
 * Zasady (model rozwoju przyjęty 16.12.2026, etap 1 „AI uczy się od księgowych”):
 * - każda decyzja to nowy wpis; korekta wskazuje poprzedni (supersedes_id), historia nie znika,
 * - decyzja księgowej obowiązuje tylko dla dokumentu albo firmy – jedna decyzja nie zmienia działania programu
 *   u innych klientów (reguły ogólne powstają osobno, z niezależną weryfikacją – etap B),
 * - zatwierdzenie przez księgową ≠ obiektywna poprawność: późniejsze ustalenia (błąd po zatwierdzeniu, niezależna
 *   kontrola, test, specjalista) idą do accounting_decision_outcomes.
 * Ten plik nie zależy od bazy – walidacja i budowa wiersza są testowane jednostkowo.
 */

export const DECISION_AREAS = {
  vat: 'VAT',
  cit: 'CIT',
  pit: 'PIT',
  ryczalt: 'Ryczałt',
  zus: 'ZUS',
  kadry_place: 'Kadry i płace',
  pelna_ksiegowosc: 'Pełna księgowość',
  kpir: 'KPiR',
  srodki_trwale: 'Środki trwałe',
  amortyzacja: 'Amortyzacja',
  ksef: 'KSeF',
  jpk: 'JPK',
  waluty: 'Rozliczenia walutowe',
  miedzynarodowe: 'Rozliczenia międzynarodowe',
  terminy: 'Terminy i obowiązki przedsiębiorców',
} as const
export type DecisionArea = keyof typeof DECISION_AREAS

export type DecisionValue = 'zatwierdz' | 'popraw' | 'odrzuc' | 'konsultacja'
export const DECISION_VALUES: readonly DecisionValue[] = ['zatwierdz', 'popraw', 'odrzuc', 'konsultacja']
export const DECISION_LABEL: Record<DecisionValue, string> = {
  zatwierdz: 'Zatwierdź',
  popraw: 'Popraw',
  odrzuc: 'Odrzuć',
  konsultacja: 'Do konsultacji',
}

/** Zakres decyzji księgowej. Reguły ogólne nie powstają z pojedynczej decyzji. */
export type DecisionScope = 'dokument' | 'firma'
export const DECISION_SCOPE_LABEL: Record<DecisionScope, string> = {
  dokument: 'tylko ten przypadek',
  firma: 'podobne przypadki tej firmy',
}

export type ConfidenceLabel = 'wysoki' | 'średni' | 'niski'

/** Późniejsze ustalenia o decyzji. */
export type OutcomeKind = 'blad_po_zatwierdzeniu' | 'potwierdzona' | 'zakwestionowana'
export type OutcomeSource = 'ksiegowa' | 'specjalista' | 'kontrola_urzedu' | 'audyt' | 'test_automatyczny'
export const OUTCOME_LABEL: Record<OutcomeKind, string> = {
  blad_po_zatwierdzeniu: 'błąd wykryty po zatwierdzeniu',
  potwierdzona: 'potwierdzona niezależnie',
  zakwestionowana: 'zakwestionowana niezależnie',
}

/** Propozycja programu / AI w chwili decyzji – to, co księgowa widziała. */
export interface AiProposalSnapshot {
  proposal: string
  argument: string
  legalBasis: string
  /** wersja obowiązujących przepisów, np. „stan prawny od 2027-01-01, sprawdzono 2026-12-16” */
  lawVersion?: string | null
  confidenceLabel: ConfidenceLabel
  /** 0–1, gdy propozycja liczy pewność liczbowo */
  confidence?: number | null
  doubts?: string | null
  /** wersja modelu AI albo „reguła programu” dla propozycji liczonych regułą */
  modelVersion: string
  ruleCode?: string | null
  ruleVersion?: string | number | null
  /** pełne dane propozycji (kwoty, zapisy) – zapisywane w kolumnie proposal */
  extra?: Record<string, unknown>
}

export interface DecisionInput {
  companyId: string
  area: string
  year: number
  proposalKey: string
  fingerprint: string
  caseId?: string | null
  caseType?: string | null
  documentType?: string | null
  documentRef?: string | null
  businessContext?: Record<string, unknown> | null
  ai: AiProposalSnapshot
  decision: string
  correction?: Record<string, unknown> | null
  justification?: string | null
  scope?: string | null
  exceptions?: string | null
  supersedesId?: string | null
  decidedBy: string
}

export type DecisionRow = Record<string, unknown>

export const isDecisionArea = (v: unknown): v is DecisionArea =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(DECISION_AREAS, v)
export const isDecisionValue = (v: unknown): v is DecisionValue =>
  typeof v === 'string' && (DECISION_VALUES as readonly string[]).includes(v)

export const caseIdFor = (area: string, year: number, proposalKey: string) => `${area}:${year}:${proposalKey}`

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim()
  return s ? s.slice(0, n) : null
}

/**
 * Sprawdza decyzję i buduje wiersz do accounting_decisions. Zwraca błąd do pokazania użytkownikowi.
 * Uzasadnienie wymagane przy każdej decyzji innej niż „Zatwierdź” i przy zakresie „firma” (decyzja działa szerzej
 * niż jeden dokument, więc musi mówić dlaczego).
 */
export function buildDecisionRow(input: DecisionInput): { row: DecisionRow } | { error: string } {
  if (!isDecisionArea(input.area)) return { error: 'Nieznany obszar księgowości' }
  if (!isDecisionValue(input.decision)) return { error: 'Nieznana decyzja' }
  if (!Number.isInteger(input.year) || input.year < 2020 || input.year > 2100) return { error: 'Błędny rok' }
  if (!input.proposalKey?.trim() || !input.fingerprint?.trim()) return { error: 'Brak identyfikatora propozycji' }
  const scope = (input.scope ?? 'dokument') as DecisionScope
  if (scope !== 'dokument' && scope !== 'firma') return { error: 'Nieznany zakres decyzji' }
  const justification = clip(input.justification, 2000)
  if ((input.decision !== 'zatwierdz' || scope === 'firma') && (justification?.length ?? 0) < 5)
    return {
      error:
        scope === 'firma' && input.decision === 'zatwierdz'
          ? 'Decyzja dla podobnych przypadków firmy wymaga uzasadnienia'
          : 'Napisz uzasadnienie decyzji',
    }
  const ai = input.ai
  const conf = ai.confidence
  if (conf != null && !(Number.isFinite(conf) && conf >= 0 && conf <= 1)) return { error: 'Błędny poziom pewności' }
  const caseId = clip(input.caseId, 300) ?? caseIdFor(input.area, input.year, input.proposalKey)
  return {
    row: {
      company_id: input.companyId,
      area: input.area,
      year: input.year,
      proposal_key: input.proposalKey,
      fingerprint: input.fingerprint,
      case_id: caseId,
      case_type: clip(input.caseType, 120),
      document_type: clip(input.documentType, 120),
      document_ref: clip(input.documentRef, 300),
      business_context: input.businessContext ?? null,
      // migawka propozycji jak w 403 (kolumna proposal) – zgodność ze starszymi odczytami
      proposal: {
        proposal: ai.proposal,
        confidence: ai.confidenceLabel,
        argument: ai.argument,
        legal_basis: ai.legalBasis,
        doubts: ai.doubts ?? null,
        rule: ai.ruleCode ?? null,
        ...(ai.extra ?? {}),
      },
      ai_proposal: clip(ai.proposal, 2000),
      ai_argument: clip(ai.argument, 4000),
      legal_basis: clip(ai.legalBasis, 2000),
      law_version: clip(ai.lawVersion, 300),
      ai_confidence_label: ai.confidenceLabel,
      ai_confidence: conf == null ? null : Math.round(conf * 1000) / 1000,
      ai_doubts: clip(ai.doubts, 2000),
      model_version: clip(ai.modelVersion, 120),
      rule_code: clip(ai.ruleCode, 120),
      rule_version: ai.ruleVersion == null ? null : String(ai.ruleVersion),
      decision: input.decision,
      correction: input.correction ?? null,
      justification,
      scope,
      exceptions: clip(input.exceptions, 2000),
      supersedes_id: input.supersedesId ?? null,
      decided_by: input.decidedBy,
    },
  }
}

/** Kolumny z migracji 403 – zapis awaryjny, gdy 404 jeszcze nie weszła do bazy. */
export const LEGACY_DECISION_COLUMNS = [
  'company_id',
  'area',
  'year',
  'proposal_key',
  'fingerprint',
  'proposal',
  'decision',
  'correction',
  'justification',
  'decided_by',
] as const

export interface DecisionHistoryEntry {
  id: string
  case_id: string | null
  proposal_key: string
  decision: DecisionValue
  correction: Record<string, unknown> | null
  justification: string | null
  scope: DecisionScope | null
  exceptions: string | null
  supersedes_id: string | null
  decided_by: string
  decided_at: string
}

/**
 * Oznacza w historii decyzje zastąpione korektą (`superseded`) i obowiązujące – ostatnia w łańcuchu korekt.
 * Wpisy sprzed 404 (bez supersedes_id) – obowiązuje najnowsza decyzja dla klucza.
 */
export function markSuperseded<
  T extends { id: string; proposal_key: string; supersedes_id?: string | null; decided_at: string },
>(rows: T[]): (T & { superseded: boolean })[] {
  const replaced = new Set(rows.map(r => r.supersedes_id).filter(Boolean) as string[])
  const newest = new Map<string, string>()
  for (const r of rows) {
    const cur = newest.get(r.proposal_key)
    const curRow = cur ? rows.find(x => x.id === cur) : null
    if (!curRow || r.decided_at > curRow.decided_at) newest.set(r.proposal_key, r.id)
  }
  return rows.map(r => ({ ...r, superseded: replaced.has(r.id) || newest.get(r.proposal_key) !== r.id }))
}
