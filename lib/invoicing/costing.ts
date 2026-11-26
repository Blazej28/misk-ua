/**
 * Kalkulacja ceny pozycji oferty z kosztów (cennik robocizny FACHOWCY, wzory z arkusza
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
  /** Tryb „Dla Andrzeja”: robocizna dla klienta (P) wpisana ręcznie */
  client_labor?: string | null
}

/** Domyślne wartości z arkusza: straty i transport 10%, koszty stałe 32%, zysk 15%. */
export const DEFAULT_COSTING: OfferCosting = { waste_pct: 10, overhead_pct: 32, profit_pct: 15, mode: 'cost' }

const n = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (typeof v !== 'string') return 0
  const x = Number(v.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}
const hasValue = (v: unknown) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(n(v)))
export const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100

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
  const overheadPct = offer.overhead_pct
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
export function catalogPrice(p: { cost_base_material?: number | string | null; cost_aux_material?: number | string | null; cost_labor?: number | string | null }, s: OfferCosting): number {
  return round2(calcCosting({ base: String(p.cost_base_material ?? 0), aux: String(p.cost_aux_material ?? 0), labor: String(p.cost_labor ?? 0) }, { ...s, mode: 'cost' }).price)
}

/** Czy pozycja cennika ma rozpisane koszty (materiał pomocniczy lub robocizna). */
export function hasCatalogCosts(p: { cost_aux_material?: number | string | null; cost_labor?: number | string | null; cost_base_material?: number | string | null }): boolean {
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
    client_labor: hasValue(r.client_labor) ? money(r.client_labor) : null,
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
