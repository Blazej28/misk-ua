import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import type { KitItemRole } from './materials'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Propozycja wyceny pozycji oferty, której nie ma w cenniku (oferta z zapytania, „Brak odpowiednika”).
 * AI dostaje materiały firmy (ceny z faktur zakupu), zestawy, podobne pozycje cennika ze stawkami robocizny
 * i działy cennika, a zwraca: krótką nazwę do cennika, dział, skład materiałów ze zużyciem na j.m.
 * i stawkę robocizny. Wszystko trafia do okna wyceny jako propozycja do sprawdzenia przez człowieka.
 */

const MODELS = [process.env.OFFER_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

export interface DraftInput {
  name: string
  unit: string
  description?: string | null
}
export interface DraftMaterial {
  id: string
  name: string
  unit: string
  /** Cena za jednostkę materiału (kg, szt.…) */
  unit_price: number
  category?: string | null
}
export interface DraftKit {
  id: string
  name: string
  unit: string
  items: string
}
export interface DraftExample {
  name: string
  unit: string
  labor: number | null
  aux: number | null
  department?: string | null
}

export interface DraftMaterialRow {
  material_id: string
  consumption: number
  reserve_pct: number
  role: KitItemRole
  note: string | null
}
export interface ItemDraft {
  catalog_name: string | null
  department: string | null
  kit_id: string | null
  materials: DraftMaterialRow[]
  /** Materiały potrzebne, których firma nie ma w bazie (do dopisania ręcznie) */
  missing: string[]
  labor: number | null
  labor_note: string | null
  /** Sugestia, czy materiał podstawowy (np. płytki) wpisuje się osobno w ofercie */
  base_note: string | null
}

export function draftPrompt(
  input: DraftInput,
  ctx: { materials: DraftMaterial[]; kits: DraftKit[]; examples: DraftExample[]; departments: string[] },
): string {
  const money = (v: number) => (Math.round(v * 100) / 100).toString()
  return [
    'Jesteś kosztorysantem firmy wykonawczej w Polsce (roboty wykończeniowe i budowlane).',
    'Klient przysłał zapytanie z pozycją, której firma nie ma w cenniku. Przygotuj kalkulację tej pracy za jednostkę miary:',
    '1) krótką, ogólną nazwę do cennika (bez marek i kolorów konkretnego klienta, np. „Układanie płytek ściennych 30x60”),',
    '2) dział cennika wyłącznie z listy działów (dokładna nazwa) albo null,',
    '3) materiały z BAZY MATERIAŁÓW FIRMY (tylko id z listy) ze zużyciem na 1 j.m. pracy w jednostce materiału, zapasem % i rolą:',
    '   "aux" = materiał pomocniczy (kleje, grunty, fugi, krzyżyki, wkręty, silikony), "base" = materiał podstawowy (płytki, płyty, profile), który firma kupuje w ramach usługi.',
    '   Materiału podstawowego wybieranego przez klienta (np. konkretne płytki z zapytania) NIE dodawaj, opisz to w base_note.',
    '4) jeśli pasuje gotowy ZESTAW firmy, podaj jego kit_id (wtedy materials może być pusty),',
    '5) stawkę ROBOCIZNY netto za j.m. (wypłata pracowników/podwykonawcy, bez materiałów, narzutów i zysku), trzymając się poziomu stawek firmy dla podobnych prac.',
    'Materiały potrzebne, których nie ma w bazie, wypisz w "missing" (krótkie nazwy).',
    '',
    `POZYCJA: ${input.name.slice(0, 600)} [${input.unit || 'j.m.?'}]${input.description ? `\nOPIS: ${input.description.slice(0, 400)}` : ''}`,
    '',
    'DZIAŁY CENNIKA:',
    ...(ctx.departments.length ? ctx.departments.map(d => `- ${d}`) : ['(brak)']),
    '',
    'BAZA MATERIAŁÓW FIRMY (id | nazwa | cena netto za jednostkę):',
    ...(ctx.materials.length
      ? ctx.materials
          .slice(0, 250)
          .map(
            m => `- ${m.id} | ${m.name}${m.category ? ` (${m.category})` : ''} | ${money(m.unit_price)} грн/${m.unit}`,
          )
      : ['(brak)']),
    '',
    'ZESTAWY FIRMY (id | nazwa [j.m.] | składniki):',
    ...(ctx.kits.length
      ? ctx.kits.slice(0, 120).map(k => `- ${k.id} | ${k.name} [${k.unit}] | ${k.items.slice(0, 200)}`)
      : ['(brak)']),
    '',
    'PODOBNE POZYCJE CENNIKA FIRMY (nazwa [j.m.]: robocizna, mat. pomocniczy):',
    ...(ctx.examples.length
      ? ctx.examples
          .slice(0, 40)
          .map(
            e =>
              `- ${e.name} [${e.unit}]: rob. ${e.labor ?? '—'} грн, pom. ${e.aux ?? '—'} грн${e.department ? ` (dział: ${e.department})` : ''}`,
          )
      : ['(brak)']),
    '',
    'Odpowiedz wyłącznie JSON:',
    '{"catalog_name":"…","department":"nazwa z listy albo null","kit_id":"id albo null","materials":[{"material_id":"…","consumption":1.5,"reserve_pct":10,"role":"aux","note":"krótko skąd zużycie"}],"missing":["…"],"labor":55,"labor_note":"krótko: zakres stawek i założenia","base_note":"…"}',
  ].join('\n')
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const num = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && v.trim()
      ? Number(v.replace(',', '.'))
      : NaN

export function parseDraft(
  text: string,
  ctx: { materialIds: Set<string>; kitIds: Set<string>; departments: string[] },
): ItemDraft | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(m[0]) as Record<string, unknown>
  } catch {
    return null
  }
  const deptByLower = new Map(ctx.departments.map(d => [d.trim().toLowerCase(), d]))
  const dept = str(raw.department, 200)
  const kit = str(raw.kit_id, 64)
  const seen = new Set<string>()
  const materials: DraftMaterialRow[] = []
  for (const r of Array.isArray(raw.materials) ? (raw.materials as Record<string, unknown>[]) : []) {
    const id = typeof r?.material_id === 'string' ? r.material_id : ''
    if (!ctx.materialIds.has(id) || seen.has(id)) continue
    const consumption = num(r.consumption)
    if (!(consumption > 0 && consumption < 10_000)) continue
    const reserve = num(r.reserve_pct)
    seen.add(id)
    materials.push({
      material_id: id,
      consumption: Math.round(consumption * 10000) / 10000,
      reserve_pct: reserve >= 0 && reserve <= 100 ? Math.round(reserve * 100) / 100 : 10,
      role: r.role === 'base' ? 'base' : 'aux',
      note: str(r.note, 300),
    })
  }
  const labor = num(raw.labor)
  return {
    catalog_name: str(raw.catalog_name, 200),
    department: dept ? (deptByLower.get(dept.toLowerCase()) ?? null) : null,
    kit_id: kit && ctx.kitIds.has(kit) ? kit : null,
    materials: materials.slice(0, 20),
    missing: (Array.isArray(raw.missing) ? raw.missing : [])
      .map(x => str(x, 120))
      .filter((x): x is string => !!x)
      .slice(0, 10),
    labor: labor >= 0 && labor < 100_000 ? Math.round(labor * 100) / 100 : null,
    labor_note: str(raw.labor_note, 400),
    base_note: str(raw.base_note, 400),
  }
}

export async function proposeItemDraft(
  companyId: string,
  userId: string | null,
  input: DraftInput,
  ctx: { materials: DraftMaterial[]; kits: DraftKit[]; examples: DraftExample[]; departments: string[] },
): Promise<ItemDraft | { error: string }> {
  const parseCtx = {
    materialIds: new Set(ctx.materials.map(m => m.id)),
    kitIds: new Set(ctx.kits.map(k => k.id)),
    departments: ctx.departments,
  }
  const prompt = draftPrompt(input, ctx)
  for (const model of MODELS) {
    try {
      await assertAiBudget(companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(60_000),
        maxOutputTokens: 2_000,
        prompt,
      })
      await recordAiTokens({ companyId, userId, source: 'offers', model: String(model), usage })
      const out = parseDraft(text, parseCtx)
      if (out) return out
    } catch (e) {
      console.error('[item-draft-ai]', model, e instanceof Error ? e.message : e)
    }
  }
  return { error: 'AI nie przygotowało propozycji. Uzupełnij wycenę ręcznie.' }
}

/** Słowa nazwy (do wyboru podobnych pozycji cennika jako przykładów dla AI). */
function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 4)
      .map(w => w.slice(0, 6)),
  )
}

/** Pozycje cennika najbardziej podobne z nazwy (najpierw te z robocizną). */
export function similarExamples<T extends { name: string; cost_labor?: number | null }>(
  name: string,
  products: T[],
  limit = 25,
): T[] {
  const w = words(name)
  return products
    .map(p => {
      const pw = words(p.name)
      let hit = 0
      for (const x of pw) if (w.has(x)) hit++
      return { p, score: hit * 2 + (p.cost_labor != null ? 1 : 0) }
    })
    .filter(x => x.score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.p)
}
