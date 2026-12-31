import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { recordAiTokens } from '@/lib/billing/usage'
import {
  buildDepartmentPrompt,
  parseDepartmentAnswer,
  sortDepartments,
  type ProductDepartment,
} from './product-departments'
import { AI_MODELS } from '@/lib/ai/models'

const MODEL = process.env.CATEGORY_AI_MODEL || process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
const BATCH = 40

/** Działy firmy (pusta lista, gdy firma ich nie ma albo baza jest przed migracją 093). */
export async function loadDepartments(companyId: string): Promise<ProductDepartment[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('product_departments')
    .select('id, name, sort, is_fallback')
    .eq('company_id', companyId)
  if (error) return []
  return sortDepartments((data ?? []) as ProductDepartment[])
}

/**
 * AI dobiera dział pozycjom cennika bez działu (wszystkim w firmie albo wskazanym).
 * Wybiera tylko z istniejących działów; niepewne zostawia bez działu (= „Inne”).
 * Przypisanie jest oznaczone department_ai = true, do sprawdzenia przez człowieka.
 */
export async function classifyProductDepartments(
  companyId: string,
  opts: { productIds?: string[]; userId?: string | null; limit?: number } = {},
): Promise<{ assigned: number; checked: number }> {
  const departments = (await loadDepartments(companyId)).filter(d => !d.is_fallback)
  if (!departments.length) return { assigned: 0, checked: 0 }
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('invoice_products')
    .select('id, name, category, description')
    .eq('company_id', companyId)
    .is('department_id', null)
    .eq('department_ai', false)
    .limit(opts.limit ?? 200)
  if (opts.productIds?.length) q = q.in('id', opts.productIds)
  const { data, error } = await q
  if (error || !data?.length) return { assigned: 0, checked: 0 }

  const { data: company } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle()
  const byName = new Map(departments.map(d => [d.name, d.id]))
  let assigned = 0
  for (let start = 0; start < data.length; start += BATCH) {
    const rows = data.slice(start, start + BATCH) as {
      id: string
      name: string
      category: string | null
      description: string | null
    }[]
    const items = rows.map((r, idx) => ({
      i: idx + 1,
      name: r.name,
      category: r.category,
      description: r.description,
    }))
    let answer: Map<number, string>
    try {
      await assertAiBudget(companyId)
      const { text, usage } = await generateText({
        model: MODEL,
        abortSignal: AbortSignal.timeout(45_000),
        prompt: buildDepartmentPrompt(departments, items, String(company?.name ?? '')),
        maxOutputTokens: 1500,
      })
      await recordAiTokens({
        companyId,
        userId: opts.userId ?? null,
        source: 'product-departments',
        model: MODEL,
        usage,
      })
      answer = parseDepartmentAnswer(text, departments)
    } catch (e) {
      console.error('[product-departments]', companyId, (e as Error).message?.slice(0, 200))
      break
    }
    for (const [idx, r] of rows.entries()) {
      const name = answer.get(idx + 1)
      const id = name ? byName.get(name) : undefined
      if (!id) continue
      // Tylko gdy dalej bez działu (ktoś mógł w międzyczasie wybrać ręcznie)
      const { error: upErr } = await supabase
        .from('invoice_products')
        .update({ department_id: id, department_ai: true })
        .eq('id', r.id)
        .is('department_id', null)
      if (!upErr) assigned++
    }
  }
  return { assigned, checked: data.length }
}
