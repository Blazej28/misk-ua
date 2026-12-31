/**
 * Indywidualny termin płatności kontrahenta (z umowy) – czyste funkcje, bez bazy i bez tekstów kraju.
 *
 * Domyślnie faktura ma „X dni od wystawienia” z Ustawień faktur. Przy kontrahencie można zapisać regułę:
 *  - days:   N dni od daty wystawienia (inaczej niż domyślnie dla firmy),
 *  - cutoff: wystawiona do dnia X miesiąca (włącznie) → dzień D, N miesięcy później;
 *            wystawiona po dniu X → dzień D, M miesięcy później
 *            (np. korporacja: do 18. → 3. dzień 2. miesiąca, po 18. → 3. dzień 3. miesiąca).
 * Dzień D większy niż liczba dni w miesiącu = ostatni dzień miesiąca (31 = „ostatni dzień”).
 * Opcjonalnie: termin w sobotę/niedzielę przesuwa się na poniedziałek.
 *
 * Kod identyczny w PL, SK i UA – teksty są w payment-terms-texts.ts.
 */

export type PaymentRuleKind = 'days' | 'cutoff'

export interface PaymentRule {
  kind: PaymentRuleKind
  /** kind 'days': liczba dni od wystawienia */
  days?: number
  /** kind 'cutoff': ostatni dzień miesiąca (włącznie) z „krótszym” terminem, 1–31 */
  cutoff_day?: number
  /** kind 'cutoff': dzień miesiąca płatności, 1–31 (31 = ostatni dzień) */
  pay_day?: number
  /** kind 'cutoff': ile miesięcy po miesiącu wystawienia, gdy wystawiona do dnia cutoff_day */
  months_before?: number
  /** kind 'cutoff': ile miesięcy po miesiącu wystawienia, gdy wystawiona po dniu cutoff_day */
  months_after?: number
  /** Termin w sobotę lub niedzielę → najbliższy poniedziałek */
  weekend_to_monday?: boolean
}

const int = (v: unknown, min: number, max: number): number | null => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= min && n <= max ? n : null
}

/** Reguła z wejścia (formularz, JSON z bazy) albo null, gdy niepełna/błędna. */
export function cleanPaymentRule(v: unknown): PaymentRule | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const weekend = r.weekend_to_monday === true
  if (r.kind === 'days') {
    const days = int(r.days, 0, 365)
    return days === null ? null : { kind: 'days', days, weekend_to_monday: weekend }
  }
  if (r.kind === 'cutoff') {
    const cutoff_day = int(r.cutoff_day, 1, 31)
    const pay_day = int(r.pay_day, 1, 31)
    const months_before = int(r.months_before, 0, 12)
    const months_after = int(r.months_after, 0, 12)
    if (cutoff_day === null || pay_day === null || months_before === null || months_after === null) return null
    return { kind: 'cutoff', cutoff_day, pay_day, months_before, months_after, weekend_to_monday: weekend }
  }
  return null
}

const iso = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d, 12)).toISOString().slice(0, 10)
const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0, 12)).getUTCDate()

/** Termin płatności (RRRR-MM-DD) dla daty wystawienia wg reguły kontrahenta. */
export function dueDateByRule(issueDate: string, rule: PaymentRule): string {
  const t = Date.parse(issueDate.slice(0, 10) + 'T12:00:00Z')
  if (!Number.isFinite(t)) return issueDate
  const d = new Date(t)
  let out: string
  if (rule.kind === 'days') {
    out = new Date(t + (rule.days ?? 0) * 86_400_000).toISOString().slice(0, 10)
  } else {
    const day = d.getUTCDate()
    const add = day <= (rule.cutoff_day ?? 31) ? (rule.months_before ?? 0) : (rule.months_after ?? 0)
    const y = d.getUTCFullYear()
    const m0 = d.getUTCMonth() + add
    const ty = y + Math.floor(m0 / 12)
    const tm = ((m0 % 12) + 12) % 12
    out = iso(ty, tm, Math.min(rule.pay_day ?? 1, daysInMonth(ty, tm)))
  }
  if (rule.weekend_to_monday) {
    const w = new Date(Date.parse(out + 'T12:00:00Z')).getUTCDay()
    if (w === 6) out = new Date(Date.parse(out + 'T12:00:00Z') + 2 * 86_400_000).toISOString().slice(0, 10)
    else if (w === 0) out = new Date(Date.parse(out + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)
  }
  return out
}

/**
 * Klucz kontrahenta – ten sam co na liście Kontrahenci i w kartotece (/invoices/contractors/[klucz]):
 * nip:cyfry, gdy jest NIP/DIČ; tax:…, gdy tylko inny identyfikator; name:…, gdy sama nazwa.
 */
export function contractorKey(
  nip: string | null | undefined,
  taxId: string | null | undefined,
  name: string | null | undefined,
): string | null {
  const digits = nip ? String(nip).replace(/\D/g, '') : ''
  if (digits) return `nip:${digits}`
  if (taxId && String(taxId).trim()) return `tax:${String(taxId).trim()}`
  const n = (name ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  return n ? `name:${n}` : null
}

/** Klucze, pod którymi może być zapisana reguła nabywcy faktury (po NIP, identyfikatorze i nazwie). */
export function buyerKeys(b: { nip?: string | null; tax_id?: string | null; name?: string | null }): string[] {
  const out = [contractorKey(b.nip, null, null), contractorKey(null, b.tax_id, null), contractorKey(null, null, b.name)]
  return [...new Set(out.filter((k): k is string => !!k))]
}

/** Reguła dla nabywcy z listy zapisanych (pierwszeństwo: NIP, identyfikator, nazwa). */
export function ruleForBuyer<T extends { contractor_key: string; rule: unknown }>(
  list: T[],
  b: { nip?: string | null; tax_id?: string | null; name?: string | null },
): (T & { rule: PaymentRule }) | null {
  for (const k of buyerKeys(b)) {
    const hit = list.find(x => x.contractor_key === k)
    const rule = hit ? cleanPaymentRule(hit.rule) : null
    if (hit && rule) return { ...hit, rule }
  }
  return null
}

/** Najdłuższy możliwy termin (w dniach od wystawienia) przy tej regule – sprawdza każdy dzień roku. */
export function maxDaysForRule(rule: PaymentRule): number {
  if (rule.kind === 'days') return rule.days ?? 0
  let max = 0
  const start = Date.parse('2027-01-01T12:00:00Z')
  for (let i = 0; i < 366; i++) {
    const issue = new Date(start + i * 86_400_000).toISOString().slice(0, 10)
    const due = dueDateByRule(issue, rule)
    max = Math.max(max, Math.round((Date.parse(due + 'T12:00:00Z') - Date.parse(issue + 'T12:00:00Z')) / 86_400_000))
  }
  return max
}

/** Gotowe warunki płatności używane w umowach (P15…P90); po wyborze pola można jeszcze zmienić. */
export const PAYMENT_PRESETS: { code: string; rule: PaymentRule }[] = [
  { code: 'P15', rule: { kind: 'days', days: 14 } },
  { code: 'P30', rule: { kind: 'cutoff', cutoff_day: 31, pay_day: 18, months_before: 1, months_after: 1 } },
  { code: 'P45', rule: { kind: 'cutoff', cutoff_day: 31, pay_day: 3, months_before: 2, months_after: 2 } },
  { code: 'P60', rule: { kind: 'cutoff', cutoff_day: 31, pay_day: 18, months_before: 2, months_after: 2 } },
  { code: 'P90', rule: { kind: 'cutoff', cutoff_day: 31, pay_day: 18, months_before: 3, months_after: 3 } },
]
