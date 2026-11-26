/**
 * Dopasowanie punktów zapytania ofertowego do pozycji cennika („Oferta z zapytania”).
 *
 * Punkt oferty zachowuje treść z zapytania (klient zwykle wymaga swoich sformułowań), a parametry
 * (j.m., cena, składniki kalkulacji) bierze z dopasowanej pozycji cennika. AI podaje trafność w %
 * i do dwóch alternatyw. Zaakceptowane dopasowanie zapisuje się jako synonim pozycji cennika
 * (offer_item_synonyms), więc następnym razem to samo sformułowanie trafia od razu (100%, „zapamiętane”).
 * Synonimy dopisujemy do istniejących pozycji, zamiast tworzyć nowe pozycje cennika.
 */

export interface MatchAlternative {
  product_id: string
  name: string
  pct: number
}

export interface OfferItemMatch {
  /** Treść punktu z zapytania (bez zmian) */
  source_text: string
  /** Dopasowana pozycja cennika (null = brak odpowiednika) */
  product_id: string | null
  product_name: string | null
  /** Trafność 0–100 */
  pct: number
  alternatives: MatchAlternative[]
  /** Przejrzane i zaakceptowane (albo znane z synonimów) */
  accepted: boolean
  /** Dopasowanie z zapamiętanego sformułowania */
  remembered?: boolean
}

/** Sformułowanie do porównań: małe litery, bez polskich znaków, interpunkcji i podwójnych spacji. */
export function normalizePhrase(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

const pctOf = (v: unknown) => {
  const x = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(x)) return 0
  // Model czasem podaje 0–1 zamiast 0–100
  const p = x > 0 && x <= 1 ? x * 100 : x
  return Math.max(0, Math.min(100, Math.round(p)))
}
const s = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Czyści dopasowanie z żądania (zapis oferty). */
export function cleanMatch(v: unknown): OfferItemMatch | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const source = s(r.source_text, 1000)
  if (!source) return null
  const alts = Array.isArray(r.alternatives) ? r.alternatives : []
  return {
    source_text: source,
    product_id: s(r.product_id, 64),
    product_name: s(r.product_name, 512),
    pct: pctOf(r.pct),
    alternatives: alts
      .map(a => (a ?? {}) as Record<string, unknown>)
      .filter(a => s(a.product_id, 64) && s(a.name, 512))
      .slice(0, 3)
      .map(a => ({ product_id: s(a.product_id, 64)!, name: s(a.name, 512)!, pct: pctOf(a.pct) })),
    accepted: !!r.accepted,
    ...(r.remembered ? { remembered: true } : {}),
  }
}

/** Kolor trafności: zielony od 85%, bursztynowy od 60%, czerwony poniżej. */
export function matchTone(pct: number): 'good' | 'mid' | 'bad' {
  return pct >= 85 ? 'good' : pct >= 60 ? 'mid' : 'bad'
}

export interface Synonym {
  product_id: string
  phrase: string
}

/** Mapa znormalizowane sformułowanie → pozycja cennika (ostatni zapis wygrywa). */
export function synonymIndex(rows: Synonym[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const r of rows) {
    const k = normalizePhrase(r.phrase)
    if (k) m.set(k, r.product_id)
  }
  return m
}

/** Sformułowania pozycji cennika do podpowiedzi dla modelu (najwyżej `max` na pozycję). */
export function synonymsByProduct(rows: Synonym[], max = 5): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const r of rows) {
    const list = m.get(r.product_id) ?? []
    if (list.length < max && !list.includes(r.phrase)) list.push(r.phrase)
    m.set(r.product_id, list)
  }
  return m
}
