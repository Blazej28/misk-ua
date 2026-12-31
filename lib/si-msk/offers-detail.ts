import { APP_LOCALE } from '@/lib/country'
import { calcCosting, type ItemCosting, type OfferCosting } from '@/lib/invoicing/costing'
import {
  kitCost,
  materialUnitPrice,
  SOURCE_LABEL,
  type CostingKit,
  type CostingMaterial,
} from '@/lib/invoicing/materials'
import { escapeData } from '@/lib/si-msk/scope'

/**
 * Szczegóły dla MiSKi: pozycje oferty (ceny, kalkulacja z kosztów, zestaw materiałów, dopasowanie z zapytania)
 * oraz zakładka „Zużycie materiałów” (materiały z cenami i zestawy ze zużyciem). Czyste formatowanie – dane podaje wywołujący.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => escapeData(v ?? '').trim()
const num = (v: unknown) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const x = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(x) ? x : 0
}
const zl = (v: number) => `${v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const q3 = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 4 })
const pct = (v: number) => `${v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })}%`
const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== ''

export interface CatalogCosts {
  name: string
  cost_base_material: number | null
  cost_aux_material: number | null
  cost_labor: number | null
  kit_id: string | null
}

export interface OfferDetailContext {
  /** Nazwy zestawów materiałów firmy (id → nazwa) */
  kits: Map<string, string>
  /** Obecne koszty pozycji cennika (id → koszty) */
  products: Map<string, CatalogCosts>
}

const MAX_LINES = 80

/** Jedna oferta z pozycjami, jak w edytorze oferty. */
export function formatOfferDetail(o: Row, ctx: OfferDetailContext): string {
  const items = (Array.isArray(o.items) ? o.items : []) as Row[]
  const offerCosting = (o.costing && typeof o.costing === 'object' ? o.costing : null) as OfferCosting | null
  const head = [
    `Oferta ${s(o.number) || 'bez numeru'}${filled(o.title) ? ` „${s(o.title)}”` : ''} dla ${s(o.buyer_name) || '—'}: ${items.length} pozycji, netto ${zl(num(o.net_total))}.`,
    offerCosting
      ? `Kalkulacja ceny z kosztów WŁĄCZONA w tej ofercie: straty i transport ${pct(num(offerCosting.waste_pct))}, koszty stałe ${pct(num(offerCosting.overhead_pct))}, zysk ${pct(num(offerCosting.profit_pct))} (dla całej oferty; pozycja może mieć własne %). Cena pozycji = ((mat. podst. + mat. pom.) × (1 + straty%) + robocizna) × (1 + koszty stałe%) × (1 + zysk%).`
      : 'Kalkulacja ceny z kosztów w tej ofercie jest wyłączona – ceny pozycji wpisane wprost.',
    'Pozycje:',
  ]
  const lines = items.slice(0, MAX_LINES).map((it, i) => formatOfferLine(i + 1, it, offerCosting, ctx))
  if (items.length > MAX_LINES) lines.push(`… i ${items.length - MAX_LINES} kolejnych pozycji`)
  return [...head, ...lines].join('\n')
}

export function formatOfferLine(
  no: number,
  it: Row,
  offerCosting: OfferCosting | null,
  ctx: OfferDetailContext,
): string {
  const qty = num(it.quantity)
  const price = num(it.unit_price)
  const disc = num(it.discount_pct)
  const parts: string[] = []
  parts.push(
    `${no}. ${s(it.name) || '(bez nazwy)'} – ${q3(qty)} ${s(it.unit)} × ${zl(price)}${disc ? ` (rabat ${pct(disc)})` : ''} = ${zl(qty * price * (1 - disc / 100))} netto`,
  )
  const pid = typeof it.product_id === 'string' && it.product_id ? it.product_id : null
  const cat = pid ? ctx.products.get(pid) : undefined
  const match = (it.match && typeof it.match === 'object' ? it.match : null) as Row | null
  if (!pid) {
    parts.push('BEZ POZYCJI Z CENNIKA' + (price === 0 ? ', cena 0 – do wyceny' : ''))
  } else if (cat) {
    parts.push(`z cennika: „${s(cat.name).slice(0, 80)}”`)
  }
  if (match)
    parts.push(
      `dopasowanie AI z zapytania ${Math.round(num(match.pct))}%${match.accepted ? ', zaakceptowane' : ', do przejrzenia'}`,
    )
  const c = (it.costing && typeof it.costing === 'object' ? it.costing : null) as ItemCosting | null
  if (c && offerCosting) {
    const r = calcCosting(c, offerCosting)
    const kit = c.kit_id ? ctx.kits.get(c.kit_id) : null
    const own = [
      filled(c.waste_pct) ? `straty ${pct(r.waste_pct)}` : null,
      filled(c.overhead_pct) ? `koszty stałe ${pct(r.overhead_pct)}` : null,
      filled(c.profit_pct) ? `zysk ${pct(r.profit_pct)}` : null,
    ].filter(Boolean)
    parts.push(
      `kalkulacja / j.m.: mat. podst. ${zl(r.base)}, mat. pom. ${zl(r.aux)} (${kit ? `z zestawu „${s(kit)}”` : 'bez zestawu – wartość wpisana lub z cennika'}), robocizna ${zl(r.labor)}` +
        `${own.length ? `, własne %: ${own.join(', ')}` : ''} → koszt całkowity ${zl(r.cost)}, cena ${zl(r.price)}, zysk ${zl(r.profit)} (${pct(Math.round(r.margin_pct * 10) / 10)})`,
    )
    if (cat) {
      const diff: string[] = []
      if (cat.cost_aux_material != null && Math.abs(num(cat.cost_aux_material) - r.aux) > 0.005)
        diff.push(`mat. pom. ${zl(num(cat.cost_aux_material))}`)
      if (cat.cost_labor != null && Math.abs(num(cat.cost_labor) - r.labor) > 0.005)
        diff.push(`robocizna ${zl(num(cat.cost_labor))}`)
      if (cat.kit_id && cat.kit_id !== c.kit_id) diff.push(`zestaw „${s(ctx.kits.get(cat.kit_id) ?? '?')}”`)
      if (diff.length)
        parts.push(
          `UWAGA: cennik ma teraz inne wartości (${diff.join(', ')}) – w pozycji można je wstawić przyciskiem „Cennik” albo wybierając zestaw`,
        )
    }
  } else if (offerCosting) {
    parts.push('cena wpisana ręcznie (bez rozbicia na koszty)')
  }
  return parts.join('; ')
}

/** Zakładka „Zużycie materiałów”: zestawy ze zużyciem i materiały z cenami. */
export function formatConsumption(
  data: { materials: CostingMaterial[]; kits: CostingKit[] },
  q: string | null,
): string {
  const t = (q ?? '').trim().toLowerCase()
  const hit = (...f: unknown[]) =>
    !t ||
    f.some(x =>
      String(x ?? '')
        .toLowerCase()
        .includes(t),
    )
  const mats = new Map(data.materials.map(m => [m.id, m]))
  const kits = data.kits.filter(
    k => hit(k.name, k.category) || (t && k.items.some(i => hit(mats.get(i.material_id)?.name))),
  )
  const materials = data.materials.filter(m => hit(m.name, m.brand, m.category))
  const pending = data.materials.filter(m => m.pending_price != null).length
  const out = [
    `Zużycie materiałów (Sprzedaż → Cennik usług i produktów → zakładka „Zużycie materiałów”): ${data.materials.length} materiałów, ${data.kits.length} zestawów${pending ? `, ${pending} nowych cen z faktur zakupu czeka na „Aktualizuj” / „Pomiń”` : ''}.`,
    'Koszt składnika zestawu na j.m. pracy = cena opakowania / ilość w opakowaniu × zużycie × (1 + zapas %). Rola „pom.” liczy się do materiału pomocniczego pozycji, „podst.” do materiału podstawowego.',
  ]
  if (!kits.length && !materials.length)
    return [...out, t ? `Nic nie pasuje do „${s(q)}”.` : 'Brak materiałów i zestawów.'].join('\n')
  const detail = !!t && kits.length <= 6
  if (kits.length) {
    out.push(`Zestawy${t ? ` pasujące do „${s(q)}”` : ''}: ${kits.length}`)
    for (const k of kits.slice(0, 60)) {
      const kc = kitCost(k, mats)
      out.push(
        `- ${s(k.name)} (na 1 ${s(k.unit)}): mat. pom. ${zl(kc.aux)}${kc.base ? `, mat. podst. ${zl(kc.base)}` : ''}${kc.proposals ? `, ${kc.proposals} wartości do sprawdzenia (na czerwono)` : ''}${kc.missing ? `, ${kc.missing} materiałów bez ceny` : ''}`,
      )
      if (detail) {
        for (const i of k.items) {
          const m = mats.get(i.material_id)
          const unit = m ? materialUnitPrice(m) : 0
          out.push(
            `   · ${s(m?.name ?? '(usunięty materiał)')}: zużycie ${q3(i.consumption)} ${s(m?.unit)}/${s(k.unit)}${i.reserve_pct ? ` + zapas ${pct(i.reserve_pct)}` : ''}, ${zl(unit)}/${s(m?.unit)} → ${zl(unit * i.consumption * (1 + i.reserve_pct / 100))}/${s(k.unit)} [${i.role === 'base' ? 'podst.' : 'pom.'}]${i.proposal || m?.proposal ? ' (do sprawdzenia)' : ''}`,
          )
        }
      }
    }
    if (kits.length > 60) out.push(`… i ${kits.length - 60} kolejnych zestawów`)
  }
  if (t && materials.length) {
    out.push(`Materiały pasujące do „${s(q)}”: ${materials.length}`)
    for (const m of materials.slice(0, 30)) {
      out.push(
        `- ${s(m.name)}${m.brand ? ` (${s(m.brand)})` : ''}: ${zl(num(m.price_net))} za ${q3(num(m.package_qty))} ${s(m.unit)} = ${zl(materialUnitPrice(m))}/${s(m.unit)}, źródło: ${SOURCE_LABEL[m.source] ?? m.source}${m.proposal ? ' (do sprawdzenia)' : ''}${m.pending_price != null ? `, nowa cena z faktury ${zl(num(m.pending_price))} czeka na decyzję` : ''}`,
      )
    }
  }
  return out.join('\n')
}
