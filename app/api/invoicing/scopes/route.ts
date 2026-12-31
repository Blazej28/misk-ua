import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, guardCompanyAdmin, dbError } from '@/lib/invoicing/api-guard'
import { cleanCategory } from '@/lib/invoicing/categories'
import { SCOPE_COLUMNS, listScopes, toScope } from '@/lib/invoicing/scopes'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const dupMsg = (m: string) => (/duplicate key|uq_invoice_scopes_name/i.test(m) ? 'Zakres o tej nazwie już istnieje' : m)

/**
 * GET /api/invoicing/scopes?company_id=… — zakresy firmy (z liczbą faktur).
 * Zwraca też zarchiwizowane (archived: true); listy wyboru je chowają.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, undefined, 'projects')
  if (g.error) return g.error
  try {
    const scopes = await listScopes(companyId!)
    if (!scopes.length) return NextResponse.json({ categories: [] })
    const supabase = createServiceRoleClient()
    const [{ data }, { data: lines }] = await Promise.all([
      allRows(
        supabase
          .from('ksef_imported_invoices')
          .select('id, scope_id')
          .eq('company_id', companyId!)
          .not('scope_id', 'is', null)
          .eq('cost_split', false),
      ),
      allRows(
        supabase
          .from('invoice_line_allocations')
          .select('invoice_id, scope_id')
          .eq('company_id', companyId!)
          .not('scope_id', 'is', null),
      ),
    ])
    const sets = new Map<string, Set<string>>()
    for (const r of [
      ...(data ?? []).map(d => ({ invoice_id: d.id as string, scope_id: d.scope_id as string })),
      ...(lines ?? []),
    ]) {
      const k = r.scope_id as string
      if (!sets.has(k)) sets.set(k, new Set())
      sets.get(k)!.add(r.invoice_id as string)
    }
    // Ten sam kształt co /api/invoicing/categories, żeby wspólne komponenty działały dla obu list
    return NextResponse.json({ categories: scopes.map(s => ({ ...s, invoice_count: sets.get(s.id)?.size ?? 0 })) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/invoicing/scopes — body { company_id, name, color } (tylko administrator firmy) */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyAdmin(companyId, 'projects')
  if (g.error) return g.error
  const c = cleanCategory(body)
  if (!c.name) return NextResponse.json({ error: 'Podaj nazwę zakresu' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: last } = await supabase
    .from('invoice_scopes')
    .select('sort_order')
    .eq('company_id', companyId!)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()
  const { data, error } = await supabase
    .from('invoice_scopes')
    .insert({
      company_id: companyId,
      name: c.name,
      color: c.color ?? 'slate',
      sort_order: c.sort_order ?? Number(last?.sort_order ?? 0) + 10,
    })
    .select(SCOPE_COLUMNS)
    .single()
  if (error) return NextResponse.json({ error: dupMsg(safeErrorText(error.message)) }, { status: 400 })
  return NextResponse.json({ category: toScope(data) })
}
