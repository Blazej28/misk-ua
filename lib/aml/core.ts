/**
 * AML w Panelu biura – część bez bazy danych i bez tekstów kraju (ten sam plik w PL, SK i UA).
 * Teksty, progi i rejestry kraju: lib/aml/texts.ts. Testy: tests/aml-core.test.ts.
 */

import { round2 } from '@/lib/utils'

export type RiskLevel = 'low' | 'standard' | 'high'
export type CardStatus = 'missing' | 'incomplete' | 'ok' | 'due_soon' | 'overdue' | 'ended'

/** Czynniki ryzyka z karty klienta: `high` – sam wystarcza do ryzyka wysokiego, `points` – sumują się, `lower` – obniża. */
export const RISK_FACTORS = [
  { key: 'pep', high: true, points: 0 },
  { key: 'sanctions_country', high: true, points: 0 },
  { key: 'unclear_owner', high: true, points: 0 },
  { key: 'cash_business', high: false, points: 1 },
  { key: 'risky_industry', high: false, points: 1 },
  { key: 'remote_no_esign', high: false, points: 1 },
  { key: 'new_business', high: false, points: 1 },
  { key: 'foreign_links', high: false, points: 1 },
  { key: 'unusual_behaviour', high: false, points: 2 },
  { key: 'known_transparent', high: false, points: -1 },
] as const
export type RiskFactorKey = (typeof RISK_FACTORS)[number]['key']
export type RiskAnswers = Partial<Record<RiskFactorKey, boolean>>

/** Co ile miesięcy odnawiać ocenę klienta (domyślne biura; ustawa wymaga „stosownie do ryzyka”). */
export const REVIEW_MONTHS: Record<RiskLevel, number> = { low: 36, standard: 24, high: 12 }
/** Ile dni przed terminem przeglądu karta jest „do odnowienia”. */
export const DUE_SOON_DAYS = 30
/** Ile lat przechowujemy dokumentację po zakończeniu współpracy. */
export const RETENTION_YEARS = 5
/** Szkolenie starsze niż tyle miesięcy – przypomnienie o kolejnym. */
export const TRAINING_MONTHS = 12

export interface RiskInput {
  answers: RiskAnswers
  /** któraś osoba z karty oznaczona jako PEP */
  anyPep?: boolean
  pepFound?: boolean
  sanctionsFound?: boolean
  registryDiscrepancy?: boolean
}

export function riskScore(input: RiskInput): { level: RiskLevel; points: number; reasons: string[] } {
  const reasons: string[] = []
  let points = 0
  let high = false
  for (const f of RISK_FACTORS) {
    if (!input.answers[f.key]) continue
    reasons.push(f.key)
    if (f.high) high = true
    points += f.points
  }
  if (input.anyPep || input.pepFound) {
    high = true
    if (!reasons.includes('pep')) reasons.push('pep')
  }
  if (input.sanctionsFound) {
    high = true
    reasons.push('sanctions_found')
  }
  if (input.registryDiscrepancy) {
    points += 1
    reasons.push('registry_discrepancy')
  }
  const level: RiskLevel = high || points >= 3 ? 'high' : points >= 1 ? 'standard' : 'low'
  return { level, points, reasons }
}

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

/** Dodaje miesiące do daty RRRR-MM-DD (31.01 + 1 mies. = 28/29.02). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, last))
  return isoDay(target)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000)
}

export function nextReviewDate(
  lastReview: string | null | undefined,
  level: RiskLevel | null | undefined,
): string | null {
  if (!lastReview || !level) return null
  return addMonths(lastReview, REVIEW_MONTHS[level])
}

export interface CardLike {
  identified_at: string | null
  registry_checked_at: string | null
  pep_checked_at: string | null
  sanctions_checked_at: string | null
  risk_level: RiskLevel | null
  risk_override: RiskLevel | null
  next_review_at: string | null
  relationship_end: string | null
}

export const effectiveRisk = (c: Pick<CardLike, 'risk_level' | 'risk_override'>): RiskLevel | null =>
  c.risk_override ?? c.risk_level ?? null

/** Czego brakuje w karcie (klucze tekstów w texts.ts → missing). */
export function missingSteps(
  c: CardLike | null,
  clientType: 'company' | 'person' = 'company',
  beneficialOwners = 0,
): string[] {
  if (!c) return ['identified', 'registry', 'pep', 'sanctions', 'risk']
  const out: string[] = []
  if (!c.identified_at) out.push('identified')
  if (clientType === 'company' && (!c.registry_checked_at || beneficialOwners === 0)) out.push('registry')
  if (!c.pep_checked_at) out.push('pep')
  if (!c.sanctions_checked_at) out.push('sanctions')
  if (!effectiveRisk(c)) out.push('risk')
  return out
}

export function cardStatus(
  c: CardLike | null,
  today: string,
  clientType: 'company' | 'person' = 'company',
  beneficialOwners = 0,
): CardStatus {
  if (!c) return 'missing'
  if (c.relationship_end && c.relationship_end <= today) return 'ended'
  if (missingSteps(c, clientType, beneficialOwners).length) return 'incomplete'
  if (c.next_review_at) {
    if (c.next_review_at < today) return 'overdue'
    if (daysBetween(today, c.next_review_at) <= DUE_SOON_DAYS) return 'due_soon'
  }
  return 'ok'
}

/** Do kiedy trzymać dokumentację klienta (5 lat od końca współpracy; trwa współpraca – null). */
export function retentionUntil(relationshipEnd: string | null | undefined): string | null {
  return relationshipEnd ? addMonths(relationshipEnd, RETENTION_YEARS * 12) : null
}

/**
 * Wniosek biura rachunkowego o dostęp do systemu GIIF (SIGIIF), Dz.U. 2026 poz. 1801, art. 9 ust. 1 pkt 4 i 5.
 * Termin zależy od tego, czy biuro do 31.12.2026 przekazało GIIF formularz identyfikujący. null = terminy minęły.
 */
export type SigiifStage = 'before' | 'registered' | 'others'
export const sigiifStage = (today: string): SigiifStage | null =>
  today < '2027-02-16' ? 'before' : today <= '2027-03-02' ? 'registered' : today <= '2027-05-31' ? 'others' : null

export function trainingDue(lastTraining: string | null | undefined, today: string): boolean {
  return !lastTraining || addMonths(lastTraining, TRAINING_MONTHS) < today
}

// Transakcje gotówkowe

export type AmlFlagKind = 'cash_threshold' | 'cash_linked' | 'cash_limit'

export interface AmlCashMove {
  key: string
  date: string
  /** + wpływ gotówki do firmy, − wydanie gotówki (waluta kraju) */
  amount: number
  source: string
  label: string
  counterparty?: string | null
  href?: string
}

export interface AmlFlag {
  /** stały klucz do zapisu decyzji, np. th:sale_payment:<id> */
  key: string
  kind: AmlFlagKind
  date: string
  /** suma (dla powiązanych – łącznie) w walucie kraju, wartość bezwzględna */
  amount: number
  direction: 'in' | 'out'
  counterparty: string | null
  moves: AmlCashMove[]
}

export interface AmlRules {
  /** próg transakcji gotówkowej (np. 10 000 EUR przeliczone na walutę kraju) */
  threshold: number
  /** ustawowy limit płatności gotówką między firmami (PL 15 000 zł, SK 5 000 EUR, UA 50 000 грн); null – brak */
  paymentLimit: number | null
  /** okno dni dla transakcji powiązanych */
  linkedDays: number
}

/** Pozycje sprzedaży i zakupu (faktury, dokumenty) – do nich stosuje się limit płatności gotówką między firmami. */
const TRADE_SOURCES = new Set(['sale', 'purchase', 'document'])

/** Słowa formy prawnej pomijane przy porównaniu kontrahentów (po usunięciu kropek i spacji między literami). */
const LEGAL_WORDS = new Set([
  'sp',
  'z',
  'o',
  'oo',
  'zoo',
  'spzoo',
  'spółka',
  'spolka',
  'j',
  'sa',
  's',
  'a',
  'as',
  'r',
  'sro',
  'тов',
  'фоп',
  'пп',
  'ат',
])

export const counterpartyKey = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(w => w && !LEGAL_WORDS.has(w))
    .join(' ')

/**
 * Wychwytuje z ruchów gotówki klienta:
 *  - cash_threshold – pojedyncza transakcja gotówkowa ≥ progu,
 *  - cash_linked – kilka mniejszych transakcji z tym samym kontrahentem w jednym kierunku w ciągu `linkedDays` dni, razem ≥ progu,
 *  - cash_limit – sprzedaż / zakup zapłacony gotówką ponad ustawowy limit płatności gotówką (poniżej progu AML).
 * Ruchy bez kontrahenta i wpłaty/wypłaty z rachunku (source 'bank') nie łączą się w powiązane.
 */
export function detectCashFlags(moves: AmlCashMove[], rules: AmlRules): AmlFlag[] {
  const flags: AmlFlag[] = []
  const abs = (n: number) => Math.abs(n)
  const dir = (m: AmlCashMove): 'in' | 'out' => (m.amount >= 0 ? 'in' : 'out')
  const small: AmlCashMove[] = []
  for (const m of moves) {
    if (!m.amount || !m.date) continue
    if (abs(m.amount) >= rules.threshold) {
      flags.push({
        key: `th:${m.key}`,
        kind: 'cash_threshold',
        date: m.date,
        amount: round2(abs(m.amount)),
        direction: dir(m),
        counterparty: m.counterparty ?? null,
        moves: [m],
      })
      continue
    }
    small.push(m)
    if (rules.paymentLimit && TRADE_SOURCES.has(m.source) && abs(m.amount) > rules.paymentLimit) {
      flags.push({
        key: `lim:${m.key}`,
        kind: 'cash_limit',
        date: m.date,
        amount: round2(abs(m.amount)),
        direction: dir(m),
        counterparty: m.counterparty ?? null,
        moves: [m],
      })
    }
  }
  // Powiązane: grupy po kontrahencie i kierunku, okno przesuwne od najstarszej pozycji
  const groups = new Map<string, AmlCashMove[]>()
  for (const m of small) {
    // Wpłaty i wypłaty z rachunku firmy (wpłatomat, bankomat) to ruchy własne, nie transakcje z kontrahentem
    if (m.source === 'bank') continue
    const cp = counterpartyKey(m.counterparty)
    if (!cp) continue
    const k = `${dir(m)}|${cp}`
    const list = groups.get(k) ?? []
    list.push(m)
    groups.set(k, list)
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue
    list.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))
    let i = 0
    while (i < list.length) {
      let sum = 0
      let j = i
      while (j < list.length && daysBetween(list[i].date, list[j].date) <= rules.linkedDays) {
        sum += abs(list[j].amount)
        j++
      }
      if (j - i >= 2 && sum >= rules.threshold) {
        const part = list.slice(i, j)
        flags.push({
          key: `ln:${part[0].key}`,
          kind: 'cash_linked',
          date: part[part.length - 1].date,
          amount: round2(sum),
          direction: dir(part[0]),
          counterparty: part[0].counterparty ?? null,
          moves: part,
        })
        i = j
      } else i++
    }
  }
  return flags.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
}

/** Ruchy z ostatnich `months` miesięcy. */
export const recentMoves = <T extends { date: string }>(moves: T[], today: string, months = 12) => {
  const from = addMonths(today, -months)
  return moves.filter(m => m.date >= from && m.date <= today)
}
