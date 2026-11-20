import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanCategory, listCategories } from '@/lib/invoicing/categories'

export const dynamic = 'force-dynamic'

const dupMsg = (m: string) => (/duplicate key|uq_invoice_categories_name/i.test(m) ? 'Kategoria o tej nazwie już istnieje' : m)

/** GET /api/invoicing/categories?company_id=… — kategorie faktur zakupowych/kosztowych (z liczbą faktur). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  try {
    const categories = await listCategories(companyId!)
    const supabase = createServiceRoleClient()
    const { data } = await supabase
      .from('ksef_imported_invoices')
      .select('category_id')
      .eq('company_id', companyId!)
      .not('category_id', 'is', null)
      .limit(20000)
    const counts = new Map<string, number>()
    for (const r of data ?? []) counts.set(r.category_id as string, (counts.get(r.category_id as string) ?? 0) + 1)
    return NextResponse.json({ categories: categories.map(c => ({ ...c, invoice_count: counts.get(c.id) ?? 0 })) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/invoicing/categories — body { company_id, name, color } */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices')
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
    .insert({ company_id: companyId, name: c.name, color: c.color ?? 'slate', sort_order: c.sort_order ?? (Number(last?.sort_order ?? 0) + 10) })
    .select('id, company_id, name, color, sort_order')
    .single()
  if (error) return NextResponse.json({ error: dupMsg(error.message) }, { status: 400 })
  // Własna kategoria przed pierwszym wczytaniem listy: domyślnych już nie zakładamy
  await supabase.from('companies').update({ invoice_categories_seeded: true }).eq('id', companyId!)
  return NextResponse.json({ category: data })
}
