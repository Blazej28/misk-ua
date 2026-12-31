/**
 * Ewidencja przychodów (ryczałt) od 2027 r.: rodzaj przychodu i powiązanie kontrahenta dla każdego zapisu
 * oraz podział kwoty na stawki (lib/ryczalt/pkt4.ts). Przed 2027 r. nic się nie zmienia.
 */
import {
  RYCZALT_RELATED_FROM_YEAR,
  SUBJECT_KIND,
  relatedOn,
  splitRyczaltRevenue,
  type RelationPeriod,
  type RyczaltPart,
  type RyczaltRevenueKind,
  type RyczaltSplitResult,
  type RyczaltSubject,
  type StoredDecision,
} from './pkt4'

export interface RelatedPartyRow extends RelationPeriod {
  id: string
  counterparty_nip: string | null
  counterparty_name: string
  basis_code: string
  basis_note?: string | null
}

export const BASIS_LABEL: Record<string, string> = {
  udzial_25: 'Udział co najmniej 25% w kapitale, głosach albo zyskach',
  kontrola_faktyczna: 'Faktyczna kontrola / wpływ na decyzje',
  malzonek_krewny: 'Małżonek, krewny albo powinowaty do II stopnia',
  wspolny_wplyw: 'Ta sama osoba (lub jej bliscy) wywiera wpływ na oba podmioty',
  spolka_niebedaca_osoba_prawna: 'Spółka niebędąca osobą prawną i jej wspólnik',
  zaklad_zagraniczny: 'Podatnik i jego zagraniczny zakład',
  inne: 'Inna podstawa (opis)',
}

/** NIP do porównań: bez kresek, spacji i prefiksu PL. */
export function normNip(v: string | null | undefined): string | null {
  const s = String(v ?? '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/^PL(?=\d{10}$)/, '')
  return s || null
}

/** Rodzaje zapisywane w bazie (kpir_overrides.ryczalt_kind, pit_settings.ryczalt_default_kind – CHECK w 402). */
const STORED_KINDS: RyczaltRevenueKind[] = ['pkt4', 'ip_lease', 'ip_copyright', 'other']

export function isRyczaltKind(v: unknown): v is RyczaltRevenueKind {
  return typeof v === 'string' && (STORED_KINDS as string[]).includes(v)
}

export interface BookRevenueInput {
  key: string
  date: string
  nip: string | null
  amount: number
  /** stawka zapisu (ręczna albo domyślna) */
  rate: number | null
  /** stawkę wybrano ręcznie w zapisie */
  rateExplicit?: boolean
  /** przedmiot umowy wybrany w zapisie */
  subject?: RyczaltSubject | null
  /** rodzaj wybrany w zapisie (wersja z 16.12.2026, gdy brak przedmiotu umowy) */
  kind?: RyczaltRevenueKind | null
  /** ręczne oznaczenie powiązania (null – wg NIP i okresów) */
  related?: boolean | null
}

export interface BookRevenueSplit {
  kind: RyczaltRevenueKind
  subject: RyczaltSubject | null
  proposalKey: string | null
  blocked: string | null
  related: boolean
  relatedBasis: string | null
  parts: RyczaltPart[]
}

/** Podział zapisów ewidencji na stawki (rok ≥ 2027). Zwraca null dla lat wcześniejszych – księga bez zmian. */
export function splitBookRevenue(
  rows: BookRevenueInput[],
  o: {
    year: number
    defaultKind: RyczaltRevenueKind | null
    defaultSubject?: RyczaltSubject | null
    parties: RelatedPartyRow[]
    decisions?: Record<string, StoredDecision>
  },
): { byKey: Map<string, BookRevenueSplit>; result: RyczaltSplitResult } | null {
  if (o.year < RYCZALT_RELATED_FROM_YEAR) return null
  const byNip = new Map<string, RelatedPartyRow[]>()
  for (const p of o.parties) {
    const n = normNip(p.counterparty_nip)
    if (!n) continue
    byNip.set(n, [...(byNip.get(n) ?? []), p])
  }
  const meta = new Map<
    string,
    { kind: RyczaltRevenueKind; subject: RyczaltSubject | null; related: boolean; basis: string | null }
  >()
  const entries = rows.map(r => {
    // przedmiot umowy w zapisie > rodzaj w zapisie > przedmiot domyślny > rodzaj domyślny > inny przychód
    const subject = r.subject ?? (r.kind ? null : (o.defaultSubject ?? null))
    const kind: RyczaltRevenueKind = subject ? SUBJECT_KIND[subject] : (r.kind ?? o.defaultKind ?? 'other')
    const periods = byNip.get(normNip(r.nip) ?? '') ?? []
    const auto = relatedOn(periods, r.date)
    const related = r.related ?? auto
    const hit = related
      ? periods
          .filter(p => p.related && p.valid_from <= r.date && (!p.valid_to || r.date <= p.valid_to))
          .sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
      : undefined
    const basis = hit
      ? `${BASIS_LABEL[hit.basis_code] ?? hit.basis_code}${hit.basis_note ? ` – ${hit.basis_note}` : ''}`
      : related
        ? 'oznaczone ręcznie w zapisie'
        : null
    meta.set(r.key, { kind, subject, related, basis })
    return {
      id: r.key,
      date: r.date,
      amount: r.amount,
      kind,
      subject,
      related,
      rate: r.rate,
      rateExplicit: !!r.rateExplicit,
    }
  })
  const result = splitRyczaltRevenue(entries, { year: o.year, decisions: o.decisions })
  const byKey = new Map<string, BookRevenueSplit>()
  for (const l of result.lines) {
    const m = meta.get(l.id)!
    byKey.set(l.id, {
      kind: m.kind,
      subject: m.subject,
      related: m.related,
      relatedBasis: m.basis,
      parts: l.parts,
      proposalKey: l.proposalKey ?? null,
      blocked: l.blocked ?? null,
    })
  }
  return { byKey, result }
}
