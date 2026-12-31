import { round2 } from '@/lib/utils'
/**
 * Kalkulacja ceny pozycji oferty z kosztów (cennik robocizny KUPCY, wzory z arkusza
 * „Zestawienie cen robocizny”). Włączana tylko dla firm z wierszem w offer_costing_settings.
 *
 * Oznaczenia jak w arkuszu (cena za jednostkę):
 *   F  materiał podstawowy (płytki, wycieraczki, kasetony; zwykle wpisywany ręcznie w ofercie)
 *   G  materiał pomocniczy (kleje, krzyżyki, silikony; z cennika)
 *   H  = (F + G) · (1 + narzut na straty i transport)
 *   I  koszty robocizny (wypłata pracowników)
 *   J  = H + I
 *   K  = J · koszty stałe firmy %
 *   L  = J + K                          koszt całkowity
 *   M  = L · planowany zysk %
 *   N  = L + M                          cena oferty
 *   O  = H · (1 + K%) · (1 + zysk%)      „Dla Andrzeja”: materiały dla klienta
 *   P  = I · (1 + K%) · (1 + zysk%)      „Dla Andrzeja”: robocizna dla klienta   (O + P = N)
 *
 * Widok „Dla Andrzeja”: wpisuje materiał podstawowy i ile chce wziąć od klienta za robociznę (P),
 * materiał pomocniczy i koszt robocizny są z cennika, a cena i zysk liczą się same:
 *   cena = O + P,  zysk = cena − L.
 */

import { addMonths, allocate, monthOf, type CostItem } from '@/lib/reports/cost-spread'

export type CostingMode = 'cost' | 'client'

/** Ustawienia kalkulacji oferty (sales_offers.costing). Procenty jako liczby, np. 10 = 10%. */
export interface OfferCosting {
  waste_pct: number
  overhead_pct: number
  profit_pct: number
  mode: CostingMode
}

/** Składniki ceny pozycji (OfferItem.costing). Kwoty netto za jednostkę, jako tekst z formularza. */
export interface ItemCosting {
  base: string
  aux: string
  labor: string
  /** Pusty = jak w całej ofercie */
  waste_pct?: string | null
  profit_pct?: string | null
  overhead_pct?: string | null
  /** Tryb „Dla Andrzeja”: robocizna dla klienta (P) wpisana ręcznie */
  client_labor?: string | null
  /** Zestaw materiałów / system (zakładka „Zużycie materiałów”), z którego wzięto materiały */
  kit_id?: string | null
}

/** Domyślne wartości z arkusza: straty i transport 10%, koszty stałe 32%, zysk 15%. */
export const DEFAULT_COSTING: OfferCosting = { waste_pct: 10, overhead_pct: 32, profit_pct: 15, mode: 'cost' }

const n = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (typeof v !== 'string') return 0
  const x = Number(v.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}
const hasValue = (v: unknown) =>
  (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(n(v)))
export { round2 }

export interface CostingResult {
  waste_pct: number
  overhead_pct: number
  profit_pct: number
  base: number
  aux: number
  /** H: materiał z narzutem na straty i transport */
  material: number
  /** I */
  labor: number
  /** J */
  direct: number
  /** K */
  overhead: number
  /** L */
  cost: number
  /** O */
  client_material: number
  /** P (wpisane w trybie „Dla Andrzeja”, wyliczone w trybie kosztów) */
  client_labor: number
  /** Cena netto za jednostkę */
  price: number
  /** Zysk za jednostkę (cena − koszt całkowity) */
  profit: number
  /** Zysk jako % ceny (marża) */
  margin_pct: number
}

/** Liczy pozycję według wzorów z arkusza. */
export function calcCosting(c: ItemCosting, offer: OfferCosting): CostingResult {
  const waste = hasValue(c.waste_pct) ? n(c.waste_pct) : offer.waste_pct
  const profitPct = hasValue(c.profit_pct) ? n(c.profit_pct) : offer.profit_pct
  const overheadPct = hasValue(c.overhead_pct) ? n(c.overhead_pct) : offer.overhead_pct
  const base = n(c.base)
  const aux = n(c.aux)
  const labor = n(c.labor)
  const material = (base + aux) * (1 + waste / 100)
  const direct = material + labor
  const overhead = direct * (overheadPct / 100)
  const cost = direct + overhead
  const up = (1 + overheadPct / 100) * (1 + profitPct / 100)
  const clientMaterial = material * up
  const formulaLabor = labor * up
  const clientMode = offer.mode === 'client' && hasValue(c.client_labor)
  const clientLabor = clientMode ? n(c.client_labor) : formulaLabor
  const price = clientMode ? clientMaterial + clientLabor : cost * (1 + profitPct / 100)
  const profit = price - cost
  return {
    waste_pct: waste,
    overhead_pct: overheadPct,
    profit_pct: profitPct,
    base,
    aux,
    material,
    labor,
    direct,
    overhead,
    cost,
    client_material: clientMaterial,
    client_labor: clientLabor,
    price,
    profit,
    margin_pct: price > 0 ? (profit / price) * 100 : 0,
  }
}

/** Cena oferty z cennika przy podanych procentach (do zapisania jako cena netto w cenniku). */
export function catalogPrice(
  p: {
    cost_base_material?: number | string | null
    cost_aux_material?: number | string | null
    cost_labor?: number | string | null
  },
  s: OfferCosting,
): number {
  return round2(
    calcCosting(
      {
        base: String(p.cost_base_material ?? 0),
        aux: String(p.cost_aux_material ?? 0),
        labor: String(p.cost_labor ?? 0),
      },
      { ...s, mode: 'cost' },
    ).price,
  )
}

/** Czy pozycja cennika ma rozpisane koszty (materiał pomocniczy lub robocizna). */
export function hasCatalogCosts(p: {
  cost_aux_material?: number | string | null
  cost_labor?: number | string | null
  cost_base_material?: number | string | null
}): boolean {
  return p.cost_labor != null || p.cost_aux_material != null || p.cost_base_material != null
}

const pct = (v: unknown, fallback: number) => {
  if (!hasValue(v)) return fallback
  const x = n(v)
  return x >= 0 && x <= 1000 ? x : fallback
}

/** Czyści ustawienia kalkulacji oferty z żądania. null = oferta bez kalkulacji. */
export function cleanOfferCosting(v: unknown): OfferCosting | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  return {
    waste_pct: pct(r.waste_pct, DEFAULT_COSTING.waste_pct),
    overhead_pct: pct(r.overhead_pct, DEFAULT_COSTING.overhead_pct),
    profit_pct: pct(r.profit_pct, DEFAULT_COSTING.profit_pct),
    mode: r.mode === 'client' ? 'client' : 'cost',
  }
}

const money = (v: unknown): string => {
  if (!hasValue(v)) return '0'
  const x = n(v)
  return String(Math.max(0, Math.round(x * 10000) / 10000))
}
const optPct = (v: unknown): string | null => (hasValue(v) && n(v) >= 0 && n(v) <= 1000 ? String(n(v)) : null)

/** Czyści składniki pozycji z żądania. null = pozycja bez kalkulacji (zwykła cena). */
export function cleanItemCosting(v: unknown): ItemCosting | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  return {
    base: money(r.base),
    aux: money(r.aux),
    labor: money(r.labor),
    waste_pct: optPct(r.waste_pct),
    profit_pct: optPct(r.profit_pct),
    overhead_pct: optPct(r.overhead_pct),
    client_labor: hasValue(r.client_labor) ? money(r.client_labor) : null,
    kit_id: typeof r.kit_id === 'string' && /^[0-9a-f-]{36}$/i.test(r.kit_id) ? r.kit_id : null,
  }
}

export interface OverheadSuggestion {
  from: string
  to: string
  months: number
  /** Koszty ogólne firmy (faktury bez projektu, rozłożone na miesiące) */
  overhead: number
  /** Koszty przypisane do projektów (materiały, podwykonawcy, robocizna na fakturach) */
  direct: number
  /** Propozycja kosztów stałych w % (overhead / direct), null gdy brak kosztów projektów */
  pct: number | null
}

/**
 * Propozycja „kosztów stałych firmy %” z modułu kosztów (zestawienie „Koszty ogólne”):
 * koszty bez projektu w ostatnich pełnych miesiącach podzielone przez koszty przypisane do projektów.
 */
export function suggestOverhead(items: CostItem[], todayMonth: string, months = 12): OverheadSuggestion {
  const to = addMonths(todayMonth, -1)
  const from = addMonths(to, -(months - 1))
  let overhead = 0
  let direct = 0
  for (const it of items) {
    for (const a of allocate(it.net, monthOf(it.start), it.spread)) {
      if (a.month < from || a.month > to) continue
      if (it.project_id) direct += a.amount
      else overhead += a.amount
    }
  }
  return {
    from,
    to,
    months,
    overhead: round2(overhead),
    direct: round2(direct),
    pct: direct > 0 ? Math.round((overhead / direct) * 1000) / 10 : null,
  }
}

/** Wartości pozycji z wcześniejszych ofert (podpowiedzi przy kalkulacji). */
export interface ItemPriceHistory {
  /** Ostatnio użyte (najnowsza oferta z tą pozycją) */
  last: {
    offer_number: string
    accepted: boolean
    date: string
    base: number
    aux: number
    labor: number
    price: number
  } | null
  /** Ostatnio zaakceptowane (domyślne przy dodaniu pozycji do nowej oferty) */
  accepted: {
    offer_number: string
    date: string
    base: number
    aux: number
    labor: number
    client_labor: number | null
    waste_pct: number | null
    profit_pct: number | null
    overhead_pct: number | null
  } | null
  /** Średnia z 3 ostatnich ofert (materiał pomocniczy i robocizna) */
  avg3: { count: number; aux: number; labor: number } | null
}

interface HistoryOffer {
  id: string
  number: string
  status: string
  issue_date: string
  items: { product_id?: string | null; unit_price?: string; costing?: Partial<ItemCosting> | null }[] | null
}

const optNum = (v: unknown) => (hasValue(v) ? n(v) : null)

/**
 * Historia cen pozycji cennika z ofert firmy. offers: od najnowszej. Pomija bieżącą ofertę (excludeId).
 * Jedna oferta liczy się raz na pozycję (pierwsze wystąpienie pozycji w ofercie).
 */
export function itemPriceHistory(
  offers: HistoryOffer[],
  productIds: string[],
  excludeId?: string | null,
): Record<string, ItemPriceHistory> {
  const out: Record<string, ItemPriceHistory> = {}
  const seen: Record<string, { aux: number; labor: number }[]> = {}
  for (const id of productIds) {
    out[id] = { last: null, accepted: null, avg3: null }
    seen[id] = []
  }
  for (const o of offers) {
    if (excludeId && o.id === excludeId) continue
    const done = new Set<string>()
    for (const it of o.items ?? []) {
      const pid = it.product_id
      if (!pid || !(pid in out) || done.has(pid) || !it.costing) continue
      done.add(pid)
      const c = it.costing
      const base = n(c.base)
      const aux = n(c.aux)
      const labor = n(c.labor)
      const h = out[pid]
      if (!h.last)
        h.last = {
          offer_number: o.number,
          accepted: o.status === 'accepted',
          date: o.issue_date,
          base,
          aux,
          labor,
          price: n(it.unit_price),
        }
      if (!h.accepted && o.status === 'accepted') {
        h.accepted = {
          offer_number: o.number,
          date: o.issue_date,
          base,
          aux,
          labor,
          client_labor: optNum(c.client_labor),
          waste_pct: optNum(c.waste_pct),
          profit_pct: optNum(c.profit_pct),
          overhead_pct: optNum(c.overhead_pct),
        }
      }
      if (seen[pid].length < 3) seen[pid].push({ aux, labor })
    }
  }
  for (const id of productIds) {
    const xs = seen[id]
    if (xs.length) {
      out[id].avg3 = {
        count: xs.length,
        aux: Math.round((xs.reduce((s, x) => s + x.aux, 0) / xs.length) * 100) / 100,
        labor: Math.round((xs.reduce((s, x) => s + x.labor, 0) / xs.length) * 100) / 100,
      }
    }
  }
  return out
}
