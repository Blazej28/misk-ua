import { createServiceRoleClient } from '@/lib/supabase/server'
import { categoriesForIndustry, industryForCompany } from '@/lib/invoicing/industry-categories'
import { allRows } from '@/lib/supabase/fetch-all'

/** Kategorie faktur zakupowych i kosztowych. Każda firma ma własną listę. */
export interface InvoiceCategory {
  id: string
  company_id: string
  name: string
  color: string
  sort_order: number
  /** Zarchiwizowana: zostaje na starych fakturach, ale nie ma jej na listach wyboru. */
  archived: boolean
  /** Sposób rozłożenia kosztu w zestawieniach: null = wartość domyślna z nazwy kategorii */
  cost_spread: 'one_time' | 'monthly' | 'spread' | null
  /** Liczba miesięcy przy rozłożeniu (cost_spread = spread) */
  spread_months: number | null
}

export const CATEGORY_COLORS = [
  'slate',
  'blue',
  'green',
  'amber',
  'orange',
  'red',
  'violet',
  'pink',
  'teal',
  'cyan',
] as const

export const CATEGORY_COLUMNS = 'id, company_id, name, color, sort_order, archived_at, cost_spread, spread_months'

export function toCategory(r: Record<string, unknown>): InvoiceCategory {
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    name: String(r.name),
    color: String(r.color),
    sort_order: Number(r.sort_order ?? 0),
    archived: !!r.archived_at,
    cost_spread:
      r.cost_spread === 'one_time' || r.cost_spread === 'monthly' || r.cost_spread === 'spread' ? r.cost_spread : null,
    spread_months: r.spread_months == null ? null : Number(r.spread_months),
  }
}

export function cleanCategory(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
  const color = CATEGORY_COLORS.includes(body.color as (typeof CATEGORY_COLORS)[number])
    ? String(body.color)
    : undefined
  const n = Number(body.sort_order)
  return { name, color, sort_order: Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.floor(n))) : undefined }
}

/**
 * Zakłada kategorie nowej firmy: zestaw dopasowany do branży (PKD), patrz industry-categories.ts.
 * Od razu włącza przypisywanie kategorii przez AI do faktur zakupowych z KSeF (tylko firmy z takim zestawem).
 * Nic nie robi, gdy firma już ma kategorie (flaga invoice_categories_seeded albo istniejące wiersze).
 */
export async function seedIndustryCategories(companyId: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('invoice_categories_seeded, pkd_main, pkd_codes')
    .eq('id', companyId)
    .maybeSingle()
  if (!company || company.invoice_categories_seeded) return false
  const template = industryForCompany(company)
  // Flaga najpierw (warunkowo), żeby dwa równoległe żądania nie założyły kategorii dwa razy
  const { data: claimed } = await supabase
    .from('companies')
    .update({ invoice_categories_seeded: true })
    .eq('id', companyId)
    .eq('invoice_categories_seeded', false)
    .select('id')
  if (!claimed?.length) return false
  const { count } = await supabase
    .from('invoice_categories')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
  if (count) return false
  await supabase.from('invoice_categories').insert(
    categoriesForIndustry(template).map((c, i) => ({
      company_id: companyId,
      name: c.name,
      color: c.color,
      sort_order: (i + 1) * 10,
    })),
  )
  await supabase.from('companies').update({ category_template: template, ai_categorize: true }).eq('id', companyId)
  return true
}

/**
 * Po pobraniu PKD z rejestru (zaraz po założeniu firmy): zakłada kategorie branżowe, a gdy firma zdążyła
 * dostać ogólny zestaw (PKD jeszcze nie było), wymienia go na branżowy – tylko jeśli żadna faktura
 * ani pozycja nie ma jeszcze kategorii i nikt nie zmieniał listy.
 */
export async function ensureIndustryCategories(companyId: string): Promise<void> {
  if (await seedIndustryCategories(companyId)) return
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('category_template, pkd_main, pkd_codes')
    .eq('id', companyId)
    .maybeSingle()
  if (!company || company.category_template !== 'ogolna') return
  const template = industryForCompany(company)
  if (template === 'ogolna') return
  const [{ count: used }, { count: usedLines }, { data: cats }] = await Promise.all([
    supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .not('category_id', 'is', null),
    supabase
      .from('invoice_line_allocations')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .not('category_id', 'is', null),
    supabase.from('invoice_categories').select('id, name').eq('company_id', companyId),
  ])
  if (used || usedLines) return
  const generic = categoriesForIndustry('ogolna')
    .map(c => c.name.toLowerCase())
    .sort()
    .join('|')
  const current = (cats ?? [])
    .map(c => String(c.name).toLowerCase())
    .sort()
    .join('|')
  if (generic !== current) return
  await supabase.from('invoice_categories').delete().eq('company_id', companyId)
  await supabase.from('invoice_categories').insert(
    categoriesForIndustry(template).map((c, i) => ({
      company_id: companyId,
      name: c.name,
      color: c.color,
      sort_order: (i + 1) * 10,
    })),
  )
  await supabase.from('companies').update({ category_template: template }).eq('id', companyId)
}

/** Lista kategorii firmy; przy pierwszym użyciu zakłada zestaw dopasowany do branży. */
export async function listCategories(companyId: string): Promise<InvoiceCategory[]> {
  const supabase = createServiceRoleClient()
  await seedIndustryCategories(companyId)
  const { data, error } = await allRows(
    supabase
      .from('invoice_categories')
      .select(CATEGORY_COLUMNS)
      .eq('company_id', companyId)
      .order('sort_order')
      .order('name'),
  )
  if (error) throw new Error(error.message)
  return (data ?? []).map(toCategory)
}
