import { createServiceRoleClient } from '@/lib/supabase/server'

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

export const CATEGORY_COLORS = ['slate', 'blue', 'green', 'amber', 'orange', 'red', 'violet', 'pink', 'teal', 'cyan'] as const

export const DEFAULT_CATEGORIES: { name: string; color: (typeof CATEGORY_COLORS)[number] }[] = [
  { name: 'Materiały i towary', color: 'blue' },
  { name: 'Usługi podwykonawców', color: 'violet' },
  { name: 'Paliwo i transport', color: 'orange' },
  { name: 'Media i telekomunikacja', color: 'cyan' },
  { name: 'Najem i leasing', color: 'teal' },
  { name: 'Biuro i oprogramowanie', color: 'pink' },
  { name: 'Księgowość i usługi prawne', color: 'green' },
  { name: 'Użyczenia / pożyczki', color: 'amber' },
  { name: 'Opłaty bankowe', color: 'cyan' },
  { name: 'ZUS', color: 'red' },
  { name: 'PIT-4', color: 'orange' },
  { name: 'Wynagrodzenia', color: 'violet' },
  { name: 'Inne koszty', color: 'slate' },
  { name: 'Akumulatory', color: 'amber' },
  { name: 'BHP', color: 'red' },
  { name: 'Usługi prawne', color: 'green' },
  { name: 'Auta', color: 'orange' },
  { name: 'Części do Elektronarzędzi', color: 'blue' },
  { name: 'Elektronarzędzia', color: 'blue' },
  { name: 'Kadrowe', color: 'violet' },
  { name: 'Kadrowe - Badania i bhp', color: 'violet' },
  { name: 'Leasing', color: 'teal' },
  { name: 'Materiał', color: 'blue' },
  { name: 'Materiał poprawki', color: 'blue' },
  { name: 'Materiał ZWROT', color: 'blue' },
  { name: 'Paliwo', color: 'orange' },
  { name: 'Podesty/drabiny', color: 'cyan' },
  { name: 'Poprawki', color: 'pink' },
  { name: 'Regały', color: 'cyan' },
  { name: 'Reklama', color: 'pink' },
  { name: 'Wynajem biura', color: 'teal' },
  { name: 'Ręczne narzędzia', color: 'blue' },
  { name: 'Rusztowania', color: 'cyan' },
  { name: 'Usługa', color: 'violet' },
  { name: 'Upominki', color: 'pink' },
  { name: 'Wózki transportowe', color: 'cyan' },
  { name: 'Wynajęcie narzędzia', color: 'teal' },
  { name: 'Wywóz śmieci', color: 'slate' },
]

export const CATEGORY_COLUMNS = 'id, company_id, name, color, sort_order, archived_at, cost_spread, spread_months'

export function toCategory(r: Record<string, unknown>): InvoiceCategory {
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    name: String(r.name),
    color: String(r.color),
    sort_order: Number(r.sort_order ?? 0),
    archived: !!r.archived_at,
    cost_spread: r.cost_spread === 'one_time' || r.cost_spread === 'monthly' || r.cost_spread === 'spread' ? r.cost_spread : null,
    spread_months: r.spread_months == null ? null : Number(r.spread_months),
  }
}

export function cleanCategory(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
  const color = CATEGORY_COLORS.includes(body.color as (typeof CATEGORY_COLORS)[number]) ? String(body.color) : undefined
  const n = Number(body.sort_order)
  return { name, color, sort_order: Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.floor(n))) : undefined }
}

/** Lista kategorii firmy; przy pierwszym użyciu zakłada domyślne (DEFAULT_CATEGORIES). */
export async function listCategories(companyId: string): Promise<InvoiceCategory[]> {
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('invoice_categories_seeded').eq('id', companyId).maybeSingle()
  if (company && !company.invoice_categories_seeded) {
    // Flaga najpierw (warunkowo), żeby dwa równoległe żądania nie założyły kategorii dwa razy
    const { data: claimed } = await supabase
      .from('companies')
      .update({ invoice_categories_seeded: true })
      .eq('id', companyId)
      .eq('invoice_categories_seeded', false)
      .select('id')
    if (claimed?.length) {
      const { count } = await supabase.from('invoice_categories').select('id', { count: 'exact', head: true }).eq('company_id', companyId)
      if (!count) {
        await supabase
          .from('invoice_categories')
          .insert(DEFAULT_CATEGORIES.map((c, i) => ({ company_id: companyId, name: c.name, color: c.color, sort_order: (i + 1) * 10 })))
      }
    }
  }
  const { data, error } = await supabase
    .from('invoice_categories')
    .select(CATEGORY_COLUMNS)
    .eq('company_id', companyId)
    .order('sort_order')
    .order('name')
  if (error) throw new Error(error.message)
  return (data ?? []).map(toCategory)
}
