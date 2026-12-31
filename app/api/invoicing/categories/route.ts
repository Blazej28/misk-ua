import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, guardCompanyAdmin, dbError } from '@/lib/invoicing/api-guard'
import { CATEGORY_COLUMNS, cleanCategory, listCategories, toCategory } from '@/lib/invoicing/categories'
import { getTemplate } from '@/lib/invoicing/industry-categories'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const dupMsg = (m: string) =>
  /duplicate key|uq_invoice_categories_name/i.test(m) ? 'Kategoria o tej nazwie już istnieje' : m

/**
 * GET /api/invoicing/categories?company_id=… — kategorie faktur zakupowych/kosztowych (z liczbą faktur).
 * Zwraca też zarchiwizowane (archived: true), żeby stare faktury pokazywały nazwę; listy wyboru je chowają.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  try {
    const categories = await listCategories(companyId!)
    const supabase = createServiceRoleClient()
    const [{ data }, { data: lines }] = await Promise.all([
      allRows(
        supabase
          .from('ksef_imported_invoices')
          .select('id, category_id')
          .eq('company_id', companyId!)
          .not('category_id', 'is', null)
          .eq('cost_split', false),
      ),
      // Faktury podzielone na pozycje liczą się w każdej kategorii swoich pozycji
      allRows(
        supabase
          .from('invoice_line_allocations')
          .select('invoice_id, category_id')
          .eq('company_id', companyId!)
          .not('category_id', 'is', null),
      ),
    ])
    const sets = new Map<string, Set<string>>()
    for (const r of [
      ...(data ?? []).map(d => ({ invoice_id: d.id as string, category_id: d.category_id as string })),
      ...(lines ?? []),
    ]) {
      const k = r.category_id as string
      if (!sets.has(k)) sets.set(k, new Set())
      sets.get(k)!.add(r.invoice_id as string)
    }
    const counts = new Map([...sets].map(([k, v]) => [k, v.size]))
    const { data: company } = await supabase
      .from('companies')
      .select('category_template, ai_categorize')
      .eq('id', companyId!)
      .maybeSingle()
    return NextResponse.json({
      categories: categories.map(c => ({ ...c, invoice_count: counts.get(c.id) ?? 0 })),
      // Zestaw dopasowany do branży (nowe firmy) i przypisywanie kategorii przez AI
      industry: company?.category_template ? getTemplate(company.category_template).label : null,
      ai_categorize: !!company?.ai_categorize,
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/invoicing/categories — body { company_id, name, color } */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const c = cleanCategory(body)
  if (!c.name) return NextResponse.json({ error: 'Podaj nazwę kategorii' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: last } = await supabase
    .from('invoice_categories')
    .select('sort_order')
    .eq('company_id', companyId!)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()
  const { data, error } = await supabase
    .from('invoice_categories')
    .insert({
      company_id: companyId,
      name: c.name,
      color: c.color ?? 'slate',
      sort_order: c.sort_order ?? Number(last?.sort_order ?? 0) + 10,
    })
    .select(CATEGORY_COLUMNS)
    .single()
  if (error) return NextResponse.json({ error: dupMsg(safeErrorText(error.message)) }, { status: 400 })
  // Własna kategoria przed pierwszym wczytaniem listy: domyślnych już nie zakładamy
  await supabase.from('companies').update({ invoice_categories_seeded: true }).eq('id', companyId!)
  return NextResponse.json({ category: toCategory(data) })
}
