/**
 * Zużycie materiałów (zakładka przy cenniku, firmy z kalkulacją cen): materiały z ceną za opakowanie
 * i zestawy dla rodzajów prac (np. płytki = grunt + klej + fuga + krzyżyki, ściana Rigips = profile + płyty + wkręty…).
 *
 * Koszt składnika zestawu na j.m. = cena opakowania / ilość w opakowaniu · zużycie na j.m. · (1 + zapas %).
 * Składnik ma rolę: „aux” liczy się do materiału pomocniczego pozycji, „base” do materiału podstawowego
 * (np. płyty i profile w ścianie działowej).
 *
 * Źródło wartości: „kalkulator” (arkusz Agnieszki), „producent” (karta systemu, do weryfikacji), „ai” (propozycja AI),
 * „user” (wpisane ręcznie). proposal = true: wartość do sprawdzenia, pokazywana na czerwono.
 */

export type MaterialSource = 'kalkulator' | 'producent' | 'ai' | 'user' | 'faktura'
export type KitItemRole = 'aux' | 'base'

export interface CostingMaterial {
  id: string
  name: string
  brand: string | null
  package_qty: number
  unit: string
  price_net: number
  category: string | null
  source: MaterialSource
  proposal: boolean
  note: string | null
  sort: number
  /** Produkt z faktury zakupu, z którego materiał bierze cenę (079) */
  purchase_key?: string | null
  /** Nowa cena z faktury czekająca na „Aktualizuj” / „Pomiń” (081) */
  pending_price?: number | null
  pending_note?: string | null
  pending_invoice_id?: string | null
}

export interface CostingKitItem {
  id?: string
  material_id: string
  consumption: number
  reserve_pct: number
  role: KitItemRole
  source: MaterialSource
  proposal: boolean
  note: string | null
}

export interface CostingKit {
  id: string
  name: string
  unit: string
  category: string | null
  note: string | null
  source_url: string | null
  sort: number
  items: CostingKitItem[]
}

export const MATERIAL_UNITS = ['kg', 'l', 'szt.', 'mb', 'm²', 'opak.']
export const SOURCE_LABEL: Record<MaterialSource, string> = {
  kalkulator: 'Kalkulator (Agnieszka)',
  producent: 'Wg producenta',
  ai: 'Propozycja AI',
  user: 'Wpisane ręcznie',
  faktura: 'Z faktury zakupu',
}

const r4 = (x: number) => Math.round(x * 10000) / 10000

/** Cena materiału za jednostkę (kg, l, szt.…). */
export function materialUnitPrice(m: Pick<CostingMaterial, 'package_qty' | 'price_net'>): number {
  const q = Number(m.package_qty)
  return q > 0 ? Number(m.price_net) / q : 0
}

/** Koszt składnika zestawu na j.m. pracy. */
export function kitItemCost(
  it: Pick<CostingKitItem, 'consumption' | 'reserve_pct'>,
  m: Pick<CostingMaterial, 'package_qty' | 'price_net'> | undefined,
): number {
  if (!m) return 0
  return materialUnitPrice(m) * Number(it.consumption) * (1 + Number(it.reserve_pct) / 100)
}

export interface KitCost {
  /** Materiał pomocniczy na j.m. */
  aux: number
  /** Materiał podstawowy na j.m. (składniki z rolą „base”) */
  base: number
  /** Czy zestaw ma niezatwierdzone propozycje (składnik albo cena materiału) */
  proposals: number
  /** Składniki bez materiału albo z ceną 0 */
  missing: number
}

export function kitCost(
  kit: Pick<CostingKit, 'items'>,
  materials: Map<string, CostingMaterial> | CostingMaterial[],
): KitCost {
  const map = Array.isArray(materials) ? new Map(materials.map(m => [m.id, m])) : materials
  let aux = 0
  let base = 0
  let proposals = 0
  let missing = 0
  for (const it of kit.items) {
    const m = map.get(it.material_id)
    if (!m || !(Number(m.price_net) > 0)) missing++
    if (it.proposal || m?.proposal) proposals++
    const c = kitItemCost(it, m)
    if (it.role === 'base') base += c
    else aux += c
  }
  return { aux: r4(aux), base: r4(base), proposals, missing }
}

const n = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN
  if (typeof v !== 'string') return NaN
  return Number(v.replace(/\s/g, '').replace(',', '.'))
}
const str = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const src = (v: unknown): MaterialSource =>
  v === 'kalkulator' || v === 'producent' || v === 'ai' || v === 'faktura' ? v : 'user'

/** Walidacja materiału z żądania. */
export function cleanMaterial(body: Record<string, unknown>): { row: Record<string, unknown> } | { error: string } {
  const name = str(body.name)
  if (!name) return { error: 'Podaj nazwę materiału' }
  const qty = n(body.package_qty)
  if (!(qty > 0)) return { error: 'Ilość w opakowaniu musi być większa od zera' }
  const price = n(body.price_net)
  if (!(price >= 0)) return { error: 'Podaj cenę netto opakowania' }
  return {
    row: {
      name,
      brand: str(body.brand, 120),
      package_qty: r4(qty),
      unit: str(body.unit, 20) ?? 'kg',
      price_net: Math.round(price * 100) / 100,
      category: str(body.category, 100),
      source: src(body.source),
      proposal: !!body.proposal,
      note: str(body.note, 500),
    },
  }
}

/** Walidacja zestawu i jego składników z żądania. */
export function cleanKit(
  body: Record<string, unknown>,
  materialIds: Set<string>,
): { row: Record<string, unknown>; items: CostingKitItem[] } | { error: string } {
  const name = str(body.name)
  if (!name) return { error: 'Podaj nazwę zestawu' }
  const items: CostingKitItem[] = []
  for (const raw of Array.isArray(body.items) ? body.items : []) {
    const it = (raw ?? {}) as Record<string, unknown>
    const material_id = typeof it.material_id === 'string' ? it.material_id : ''
    if (!material_id) continue
    if (!materialIds.has(material_id)) return { error: 'Składnik zestawu wskazuje nieznany materiał' }
    const consumption = n(it.consumption)
    if (!(consumption >= 0)) return { error: 'Zużycie musi być liczbą' }
    const reserve = typeof it.reserve_pct === 'string' && !it.reserve_pct.trim() ? NaN : n(it.reserve_pct)
    items.push({
      material_id,
      consumption: r4(consumption),
      reserve_pct: reserve >= 0 && reserve <= 500 ? Math.round(reserve * 100) / 100 : 10,
      role: it.role === 'base' ? 'base' : 'aux',
      source: src(it.source),
      proposal: !!it.proposal,
      note: str(it.note, 500),
    })
  }
  return {
    row: {
      name,
      unit: str(body.unit, 20) ?? 'm²',
      category: str(body.category, 100),
      note: str(body.note, 1000),
      // Tylko adresy http(s): link „Źródło” nie może być javascript: ani data:
      source_url: httpUrl(str(body.source_url, 500)),
    },
    items,
  }
}

/** Adres http(s) albo null (inne schematy, np. javascript:, odrzucamy). */
function httpUrl(v: string | null | undefined): string | null {
  if (!v) return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}
