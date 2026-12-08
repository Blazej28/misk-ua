import { generateText } from '@/lib/ai/private'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { recordAiTokens } from '@/lib/billing/usage'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { getTemplate } from '@/lib/invoicing/industry-categories'

/**
 * AI przypisuje kategorie kosztów do faktur zakupowych z KSeF (bez kategorii).
 * Działa tylko w firmach, które dostały zestaw kategorii dopasowany do branży (companies.ai_categorize),
 * czyli w nowych firmach. Firm z wcześniej ułożonymi kategoriami nie dotyka.
 *
 * AI patrzy na dostawcę i pozycje faktury (z XML), zna branżę firmy i kilkadziesiąt faktur, którym
 * kategorię nadał człowiek (żeby trzymać się jego wyborów). Gdy nie jest pewne, zostawia fakturę bez kategorii.
 * Przypisanie przez AI jest oznaczone (category_ai) i znika, gdy ktoś zmieni kategorię ręcznie.
 */

const MODEL = process.env.CATEGORY_AI_MODEL || process.env.DOCUMENT_AI_MODEL || 'anthropic/claude-haiku-5.5'
const BATCH = 25
/** Bez XML czekamy na jego pobranie (pozycje faktury dużo mówią); po tylu dniach oceniamy po samym dostawcy. */
const XML_WAIT_DAYS = 3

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
  const out: CategorizeResult = { checked: 0, assigned: 0, errors: 0 }
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('name, ai_categorize, category_template')
    .eq('id', companyId)
    .maybeSingle()
  if (!company?.ai_categorize) return out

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
    .select('seller_name, category_id')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('category_ai', false)
    .not('category_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(200)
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
    if (skip.size) q = q.not('id', 'in', `(${[...skip].join(',')})`)
    const { data: rows, error } = await q
    if (error || !rows?.length) {
      if (error) out.errors++
      break
    }
    for (const r of rows) skip.add(String(r.id))

    const invoices: CategorizeInvoice[] = rows.map((r, idx) => ({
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

    const now = new Date().toISOString()
    for (const [idx, r] of rows.entries()) {
      const name = answer.get(idx + 1)
      const hasXml = !!r.xml_content
      const waitedLongEnough = r.created_at ? new Date(String(r.created_at)).getTime() < waitCutoff : true
      if (name) {
        const { error: upErr } = await supabase
          .from('ksef_imported_invoices')
          .update({ category_id: idByName.get(name), category_ai: true, category_ai_checked_at: now })
          .eq('id', r.id)
          .is('category_id', null)
        if (upErr) out.errors++
        else out.assigned++
      } else if (hasXml || waitedLongEnough) {
        // Oceniona i bez pewnej kategorii: nie pytamy ponownie
        await supabase.from('ksef_imported_invoices').update({ category_ai_checked_at: now }).eq('id', r.id)
      }
      out.checked++
    }
  }
  return out
}

/** Wszystkie firmy z włączonym przypisywaniem przez AI (cron nocny). */
export async function categorizeAllCompanies(deadline: number): Promise<Record<string, CategorizeResult>> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('companies').select('id').eq('ai_categorize', true)
  const result: Record<string, CategorizeResult> = {}
  for (const c of data ?? []) {
    if (Date.now() > deadline) break
    try {
      result[c.id as string] = await categorizeCompanyPurchases(c.id as string, { deadline })
    } catch (e) {
      console.error('[ai-categorize] company failed', c.id, (e as Error).message)
    }
  }
  return result
}
