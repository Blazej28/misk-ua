/**
 * Silnik uczenia MiSK – etap B: rodzaje wiedzy księgowej i poziomy zatwierdzenia (tabele accounting_knowledge
 * i accounting_knowledge_events, migracja 405). Reguły przejść pilnuje baza (trigger); tu są te same zasady dla
 * ekranu (które przyciski pokazać) i kolejność stosowania wiedzy.
 *
 * Kategorie NIE są równoważne: przepis > stanowisko organu > orzeczenie > interpretacja indywidualna (tylko jej firma)
 * > polityka rachunkowości firmy > decyzja księgowej > preferencja klienta > robocza interpretacja AI > do weryfikacji.
 * Automatycznie działa tylko wiedza „zatwierdzona przez specjalistę” (dla wszystkich) albo „reguła firmy” (dla tej
 * firmy). Propozycje i wiedza zweryfikowana bez zatwierdzenia są tylko podpowiedzią z zaznaczeniem statusu.
 */

export const KNOWLEDGE_KINDS = {
  przepis: 'Obowiązujący przepis',
  stanowisko_organu: 'Oficjalne stanowisko organu',
  orzeczenie: 'Orzeczenie sądu',
  interpretacja_indywidualna: 'Interpretacja indywidualna',
  polityka_rachunkowosci: 'Polityka rachunkowości firmy',
  decyzja_ksiegowej: 'Decyzje księgowych',
  preferencja_klienta: 'Preferencja klienta',
  robocza_interpretacja_ai: 'Robocza interpretacja AI',
  do_weryfikacji: 'Wymaga dalszej weryfikacji',
} as const
export type KnowledgeKind = keyof typeof KNOWLEDGE_KINDS

/** Kolejność stosowania (mniejsza liczba = mocniejsze źródło). */
export const KIND_RANK: Record<KnowledgeKind, number> = {
  przepis: 1,
  stanowisko_organu: 2,
  orzeczenie: 3,
  interpretacja_indywidualna: 4,
  polityka_rachunkowosci: 5,
  decyzja_ksiegowej: 6,
  preferencja_klienta: 7,
  robocza_interpretacja_ai: 8,
  do_weryfikacji: 9,
}

/** Rodzaje, które zawsze dotyczą jednej firmy – nigdy nie stają się regułą dla wszystkich. */
export const COMPANY_ONLY_KINDS: readonly KnowledgeKind[] = [
  'interpretacja_indywidualna',
  'polityka_rachunkowosci',
  'preferencja_klienta',
]

export const KNOWLEDGE_LEVELS = {
  do_ustalenia: 'Do ustalenia',
  regula_firmy: 'Reguła konkretnej firmy',
  propozycja_ogolna: 'Propozycja reguły ogólnej',
  zweryfikowana_niezaleznie: 'Zweryfikowana niezależnie',
  zatwierdzona_specjalista: 'Zatwierdzona przez specjalistę',
  wycofana: 'Wycofana lub nieaktualna',
} as const
export type KnowledgeLevel = keyof typeof KNOWLEDGE_LEVELS

export type ActorRole = 'ksiegowa' | 'administrator' | 'specjalista' | 'system'

export interface KnowledgeItem {
  id: string
  area: string
  kind: KnowledgeKind
  company_id: string | null
  title: string
  statement: string
  exceptions?: string | null
  legal_basis?: string | null
  valid_from?: string | null
  valid_to?: string | null
  level: KnowledgeLevel
  created_by?: string
}

export const isKnowledgeKind = (v: unknown): v is KnowledgeKind =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(KNOWLEDGE_KINDS, v)
export const isKnowledgeLevel = (v: unknown): v is KnowledgeLevel =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(KNOWLEDGE_LEVELS, v)

/** Dozwolone następne poziomy (bez sprawdzania osób – to robi baza). */
export function nextLevels(item: Pick<KnowledgeItem, 'level' | 'company_id'>): KnowledgeLevel[] {
  switch (item.level) {
    case 'do_ustalenia':
      return item.company_id ? ['regula_firmy', 'wycofana'] : ['propozycja_ogolna', 'wycofana']
    case 'propozycja_ogolna':
      return ['zweryfikowana_niezaleznie', 'wycofana']
    case 'zweryfikowana_niezaleznie':
      return ['zatwierdzona_specjalista', 'wycofana']
    case 'regula_firmy':
    case 'zatwierdzona_specjalista':
      return ['wycofana']
    default:
      return []
  }
}

const inForce = (k: Pick<KnowledgeItem, 'valid_from' | 'valid_to'>, onDate: string) =>
  (!k.valid_from || k.valid_from <= onDate) && (!k.valid_to || k.valid_to >= onDate)

/**
 * Wiedza dla przypadku firmy w dniu: `apply` – działa automatycznie (zatwierdzona przez specjalistę albo reguła tej
 * firmy), `hints` – tylko podpowiedź do decyzji księgowej (propozycje, zweryfikowane bez zatwierdzenia, robocze).
 * Wiedza innej firmy nigdy nie trafia do wyniku. Kolejność: mocniejsze źródło pierwsze.
 */
export function knowledgeFor(
  items: KnowledgeItem[],
  q: { companyId: string; area: string; onDate: string },
): { apply: KnowledgeItem[]; hints: KnowledgeItem[] } {
  const apply: KnowledgeItem[] = []
  const hints: KnowledgeItem[] = []
  for (const k of items) {
    if (k.area !== q.area || k.level === 'wycofana' || !inForce(k, q.onDate)) continue
    if (k.company_id && k.company_id !== q.companyId) continue
    if (k.level === 'zatwierdzona_specjalista' && !k.company_id) apply.push(k)
    else if (k.level === 'regula_firmy' && k.company_id === q.companyId) apply.push(k)
    else if (k.level === 'propozycja_ogolna' || k.level === 'zweryfikowana_niezaleznie' || k.level === 'do_ustalenia')
      hints.push(k)
  }
  const byRank = (a: KnowledgeItem, b: KnowledgeItem) => KIND_RANK[a.kind] - KIND_RANK[b.kind]
  return { apply: apply.sort(byRank), hints: hints.sort(byRank) }
}

/**
 * Czy decyzje księgowych mogą być podstawą propozycji reguły ogólnej: zgodne (Zatwierdź/Popraw) z co najmniej
 * 2 firm i bez zgłoszonego błędu ani zakwestionowania. To dopiero propozycja – dalej niezależna weryfikacja
 * i zatwierdzenie przez specjalistę.
 */
export function canProposeFromDecisions(
  decisions: { company_id: string; decision: string; outcomes?: { kind: string }[] }[],
): { ok: boolean; reason?: string } {
  const good = decisions.filter(d => d.decision === 'zatwierdz' || d.decision === 'popraw')
  if (good.some(d => (d.outcomes ?? []).some(o => o.kind === 'blad_po_zatwierdzeniu' || o.kind === 'zakwestionowana')))
    return { ok: false, reason: 'Wśród decyzji jest zgłoszony błąd albo zakwestionowanie' }
  if (new Set(good.map(d => d.company_id)).size < 2)
    return { ok: false, reason: 'Potrzebne zgodne decyzje z co najmniej 2 firm' }
  return { ok: true }
}
