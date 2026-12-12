import { generateText } from '@/lib/ai/private'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { recordAiTokens } from '@/lib/billing/usage'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { getTemplate } from '@/lib/invoicing/industry-categories'
import { buildSupplierRules, ruleFor } from '@/lib/invoicing/supplier-rules'

/**
 * AI przypisuje kategorie kosztów do faktur zakupowych z KSeF (bez kategorii).
 * Działa tylko w firmach, które dostały zestaw kategorii dopasowany do branży (companies.ai_categorize),
 * czyli w nowych firmach. Firm z wcześniej ułożonymi kategoriami nie dotyka.
 *
 * AI patrzy na dostawcę i pozycje faktury (z XML), zna branżę firmy i kilkadziesiąt faktur, którym
 * kategorię nadał człowiek (żeby trzymać się jego wyborów). Gdy nie jest pewne, zostawia fakturę bez kategorii.
 * Przypisanie przez AI jest oznaczone (category_ai) i znika, gdy ktoś zmieni kategorię ręcznie.
 *
 * Uczenie z decyzji (reguły dostawców, lib/invoicing/supplier-rules.ts): gdy firma 2 razy z rzędu dała fakturom
 * dostawcy tę samą kategorię, kolejne faktury od niego dostają ją od razu, bez AI (category_source 'rule').
 * Reguły działają we WSZYSTKICH firmach z kategoriami – w firmach bez AI tylko dla faktur z ostatnich
 * RULES_ONLY_DAYS dni (stare faktury zostają nietknięte). Każda propozycja i poprawka trafia do dziennika
 * miska_learning_events (trigger w bazie) – z niego liczona jest trafność MiSKi.
 */

const MODEL = process.env.CATEGORY_AI_MODEL || process.env.DOCUMENT_AI_MODEL || 'anthropic/claude-haiku-5.5'
const BATCH = 25
/** Bez XML czekamy na jego pobranie (pozycje faktury dużo mówią); po tylu dniach oceniamy po samym dostawcy. */
const XML_WAIT_DAYS = 3
/** Firmy bez AI: reguły dostawców tylko dla faktur dodanych w tylu ostatnich dniach. */
const RULES_ONLY_DAYS = 30

export interface CategorizeInvoice {
  /** numer w zapytaniu (1…n) */
  i: number
  seller: string
  nip: string | null
  net: number
  lines: string[]
}

export interface CategorizeResult {
  checked: number
  assigned: number
  /** z tego nadane regułą dostawcy (bez AI) */
  ruled: number
  errors: number
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Nazwy pozycji z XML faktury (najwyżej 8, skrócone). */
export function lineNames(xml: string | null | undefined): string[] {
  if (!xml) return []
  try {
    const names = parseFaXml(xml).lines.map(l => clean(l.name)).filter(Boolean)
    return [...new Set(names)].slice(0, 8).map(n => n.slice(0, 90))
  } catch {
    return []
  }
}

export function buildPrompt(opts: {
  industry: string
  companyName: string
  categories: string[]
  examples: { seller: string; category: string }[]
  invoices: CategorizeInvoice[]
}): string {
  const ex = opts.examples.length
    ? `\nTak ta firma sama przypisała kategorie wcześniej (dostawca → kategoria), trzymaj się tego stylu:\n${opts.examples.map(e => `- ${e.seller} → ${e.category}`).join('\n')}\n`
    : ''
  const inv = opts.invoices
    .map(f => {
      const lines = f.lines.length ? `\n   pozycje: ${f.lines.join('; ')}` : '\n   pozycje: (brak danych)'
      return `${f.i}. dostawca: ${f.seller}${f.nip ? ` (NIP ${f.nip})` : ''}, netto ${f.net.toFixed(2)} грн${lines}`
    })
    .join('\n')
  return `Jesteś księgową. Firma „${opts.companyName}”, branża: ${opts.industry}.
Przypisz każdej fakturze zakupowej jedną kategorię kosztu z listy firmy. Używaj wyłącznie nazw z listy, dokładnie tak, jak są zapisane.
Kieruj się tym, co kupiono (pozycje), a dopiero potem dostawcą. Jeśli nie da się sensownie ocenić, wpisz null — lepiej zostawić fakturę bez kategorii niż przypisać źle.
Kategorii „ZUS”, „PIT-4” i „Wynagrodzenia” nie używaj dla faktur.

Kategorie firmy:
${opts.categories.map(c => `- ${c}`).join('\n')}
${ex}
Faktury:
${inv}

Odpowiedz samym JSON-em, bez komentarza: [{"i": 1, "category": "nazwa z listy albo null"}, ...]`
}

/** Odpowiedź AI → numer faktury → nazwa kategorii z listy (inne nazwy odrzucamy). */
export function parseAnswer(text: string, categories: string[]): Map<number, string> {
  const out = new Map<number, string>()
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) return out
  let arr: unknown
  try {
    arr = JSON.parse(m[0])
  } catch {
    return out
  }
  if (!Array.isArray(arr)) return out
  const byLower = new Map(categories.map(c => [c.trim().toLowerCase(), c]))
  const blocked = new Set(['zus', 'pit-4', 'wynagrodzenia'])
  for (const r of arr as { i?: unknown; category?: unknown }[]) {
    const i = Number(r?.i)
    if (!Number.isInteger(i) || typeof r?.category !== 'string') continue
    const k = r.category.trim().toLowerCase()
    const name = byLower.get(k)
    if (name && !blocked.has(k)) out.set(i, name)
  }
  return out
}

/** Przypisuje kategorie fakturom zakupowym jednej firmy, aż do `deadline` (ms) albo `max` faktur. */
export async function categorizeCompanyPurchases(companyId: string, opts: { deadline: number; max?: number }): Promise<CategorizeResult> {
  const out: CategorizeResult = { checked: 0, assigned: 0, ruled: 0, errors: 0 }
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('name, ai_categorize, category_template')
    .eq('id', companyId)
    .maybeSingle()
  if (!company) return out
  const useAi = !!company.ai_categorize

  const { data: cats } = await supabase
    .from('invoice_categories')
    .select('id, name')
    .eq('company_id', companyId)
    .is('archived_at', null)
  const categories = (cats ?? []).map(c => ({ id: String(c.id), name: String(c.name) }))
  if (!categories.length) return out
  const idByName = new Map(categories.map(c => [c.name, c.id]))
  const nameById = new Map(categories.map(c => [c.id, c.name]))

  // Wybory człowieka: ostatnie faktury z kategorią nadaną ręcznie (po jednej na dostawcę)
  const { data: manual } = await supabase
    .from('ksef_imported_invoices')
    .select('seller_name, seller_nip, category_id')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('category_ai', false)
    .not('category_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1000)
  // Reguły dostawców: tylko na aktywne kategorie firmy
  const rules = buildSupplierRules(
    (manual ?? [])
      .filter(r => nameById.has(String(r.category_id)))
      .map(r => ({ sellerNip: (r.seller_nip as string | null) ?? null, sellerName: (r.seller_name as string | null) ?? null, categoryId: String(r.category_id) })),
  )
  // Wspólne reguły MiSK (miska_learned_patterns): dostawca → nazwa kategorii, gdy ≥3 firmy księgują go tak samo.
  // Bez danych firm; działa, gdy ta firma ma kategorię o tej samej nazwie i nie ma własnej reguły.
  const { data: patterns } = await supabase.from('miska_learned_patterns').select('pattern_key, value').eq('kind', 'category').limit(20000)
  const idByLower = new Map(categories.map(c => [c.name.trim().toLowerCase(), c.id]))
  const shared = new Map<string, string>()
  for (const p of patterns ?? []) {
    const id = idByLower.get(String(p.value))
    if (id) shared.set(String(p.pattern_key), id)
  }
  if (!useAi && !rules.size && !shared.size) return out
  const examples: { seller: string; category: string }[] = []
  const seenSellers = new Set<string>()
  for (const r of manual ?? []) {
    const seller = clean(String(r.seller_name ?? ''))
    const category = nameById.get(String(r.category_id))
    if (!seller || !category || seenSellers.has(seller.toLowerCase())) continue
    seenSellers.add(seller.toLowerCase())
    examples.push({ seller: seller.slice(0, 80), category })
    if (examples.length >= 30) break
  }

  const industry = getTemplate(company.category_template).label
  const max = opts.max ?? 500
  const skip = new Set<string>()
  const waitCutoff = Date.now() - XML_WAIT_DAYS * 86400000

  while (Date.now() < opts.deadline && out.checked < max) {
    let q = supabase
      .from('ksef_imported_invoices')
      .select('id, seller_name, seller_nip, net_amount, xml_content, created_at')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .is('category_id', null)
      .eq('cost_split', false)
      .is('category_ai_checked_at', null)
      .order('issue_date', { ascending: false })
      .order('id')
      .limit(BATCH)
    if (!useAi) q = q.gte('created_at', new Date(Date.now() - RULES_ONLY_DAYS * 86400000).toISOString())
    if (skip.size) q = q.not('id', 'in', `(${[...skip].join(',')})`)
    const { data: rows, error } = await q
    if (error || !rows?.length) {
      if (error) out.errors++
      break
    }
    for (const r of rows) skip.add(String(r.id))

    // Najpierw reguły dostawców (bez AI)
    const now = new Date().toISOString()
    const forAi: typeof rows = []
    for (const r of rows) {
      const own = ruleFor(rules, r.seller_nip as string | null, r.seller_name as string | null)
      const ruled = own ?? ruleFor(shared, r.seller_nip as string | null, null)
      if (!ruled) {
        if (useAi) forAi.push(r)
        else out.checked++
        continue
      }
      const ok = await setCategory(supabase, String(r.id), ruled, own ? 'rule' : 'global', now)
      if (ok) {
        out.assigned++
        out.ruled++
      } else out.errors++
      out.checked++
    }
    if (!forAi.length) continue

    const invoices: CategorizeInvoice[] = forAi.map((r, idx) => ({
      i: idx + 1,
      seller: clean(String(r.seller_name ?? 'nieznany')).slice(0, 100),
      nip: r.seller_nip ? String(r.seller_nip) : null,
      net: Number(r.net_amount ?? 0),
      lines: lineNames(r.xml_content as string | null),
    }))

    let answer: Map<number, string>
    try {
      const { text, usage } = await generateText({
        model: MODEL,
        abortSignal: AbortSignal.timeout(Math.max(10_000, Math.min(60_000, opts.deadline - Date.now()))),
        prompt: buildPrompt({ industry, companyName: String(company.name ?? ''), categories: categories.map(c => c.name), examples, invoices }),
        maxOutputTokens: 2000,
      })
      await recordAiTokens({ companyId, source: 'invoice-categories', model: MODEL, usage })
      answer = parseAnswer(text, categories.map(c => c.name))
    } catch (e) {
      console.error('[ai-categorize]', companyId, (e as Error).message?.slice(0, 200))
      out.errors++
      break
    }

    for (const [idx, r] of forAi.entries()) {
      const name = answer.get(idx + 1)
      const hasXml = !!r.xml_content
      const waitedLongEnough = r.created_at ? new Date(String(r.created_at)).getTime() < waitCutoff : true
      if (name) {
        if (await setCategory(supabase, String(r.id), idByName.get(name)!, 'ai', now)) out.assigned++
        else out.errors++
      } else if (hasXml || waitedLongEnough) {
        // Oceniona i bez pewnej kategorii: nie pytamy ponownie
        await supabase.from('ksef_imported_invoices').update({ category_ai_checked_at: now }).eq('id', r.id)
      }
      out.checked++
    }
  }
  return out
}

/** Kategoria nadana automatycznie (AI albo regułą); bez kolumny category_source (przed migracją) – bez niej. */
async function setCategory(
  supabase: ReturnType<typeof createServiceRoleClient>,
  id: string,
  categoryId: string,
  source: 'ai' | 'rule' | 'global',
  now: string,
): Promise<boolean> {
  const base = { category_id: categoryId, category_ai: true, category_ai_checked_at: now }
  let { error } = await supabase.from('ksef_imported_invoices').update({ ...base, category_source: source }).eq('id', id).is('category_id', null)
  if (error && (error.code === 'PGRST204' || error.code === '42703')) {
    ;({ error } = await supabase.from('ksef_imported_invoices').update(base).eq('id', id).is('category_id', null))
  }
  return !error
}

/** Firmy z przypisywaniem przez AI oraz firmy z nowymi fakturami bez kategorii (reguły dostawców) – cron nocny. */
export async function categorizeAllCompanies(deadline: number): Promise<Record<string, CategorizeResult>> {
  const supabase = createServiceRoleClient()
  // Najpierw odśwież wspólne reguły MiSK z decyzji wszystkich firm (bez danych firm)
  await supabase.rpc('miska_refresh_learned_patterns', { p_min_companies: 3 }).then(({ error }) => error && console.warn('[ai-categorize] wspólne reguły:', error.message))
  const [{ data: aiCompanies }, { data: fresh }] = await Promise.all([
    supabase.from('companies').select('id').eq('ai_categorize', true),
    supabase
      .from('ksef_imported_invoices')
      .select('company_id')
      .eq('subject_type', 'Subject2')
      .is('category_id', null)
      .gte('created_at', new Date(Date.now() - RULES_ONLY_DAYS * 86400000).toISOString())
      .limit(5000),
  ])
  const ids = [...new Set([...(aiCompanies ?? []).map(c => String(c.id)), ...(fresh ?? []).map(r => String(r.company_id))])]
  const result: Record<string, CategorizeResult> = {}
  for (const id of ids) {
    const c = { id }
    if (Date.now() > deadline) break
    try {
      result[c.id] = await categorizeCompanyPurchases(c.id, { deadline })
    } catch (e) {
      console.error('[ai-categorize] company failed', c.id, (e as Error).message)
    }
  }
  return result
}
