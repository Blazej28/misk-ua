import { createServiceRoleClient } from '@/lib/supabase/server'
import { listCategories } from '@/lib/invoicing/categories'
import { listScopes } from '@/lib/invoicing/scopes'
import { resolveSpread, type CostItem } from './cost-spread'

type Row = Record<string, unknown>

/** Wszystkie wiersze zapytania (Supabase oddaje najwyżej 1000 naraz). */
async function all(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
) {
  const out: Row[] = []
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as Row[]))
    if (!data || data.length < 1000) break
  }
  return out
}

const num = (v: unknown) => Number(v) || 0
const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

export const INVOICE_SPREAD_COLUMNS = 'cost_spread, spread_months, spread_start'

/**
 * Koszty firmy do zestawień: faktury zakupowe netto (bez ukrytych i odrzuconych).
 * Faktura podzielona na pozycje daje osobny koszt dla każdej pozycji (z jej projektem, kategorią i zakresem).
 * since: najstarsza data wystawienia (YYYY-MM-DD).
 */
export async function loadCostItems(companyId: string, since: string) {
  const supabase = createServiceRoleClient()
  const [categories, scopes] = await Promise.all([listCategories(companyId), listScopes(companyId)])
  const { data: catSettings } = await supabase
    .from('invoice_categories')
    .select('id, cost_spread, spread_months')
    .eq('company_id', companyId)
  const settings = new Map((catSettings ?? []).map(c => [String(c.id), c as Row]))
  const catById = new Map(categories.map(c => [c.id, c]))

  const invoices = await all((a, b) =>
    supabase
      .from('ksef_imported_invoices')
      .select(
        'id, invoice_number, seller_name, issue_date, net_amount, net_pln, category_id, scope_id, project_id, cost_split, review_status, private_status, ' +
          INVOICE_SPREAD_COLUMNS,
      )
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .gte('issue_date', since)
      .order('issue_date')
      .order('id')
      .range(a, b),
  )
  // Prywatne zakupy (do zwrotu firmie) nie są kosztem firmy
  const live = invoices.filter(
    i => i.review_status !== 'hidden' && i.review_status !== 'rejected' && !i.private_status && i.issue_date,
  )
  const splitIds = live.filter(i => i.cost_split).map(i => String(i.id))
  const lines: Row[] = []
  for (let i = 0; i < splitIds.length; i += 200) {
    const chunk = splitIds.slice(i, i + 200)
    lines.push(
      ...(await all((a, b) =>
        supabase
          .from('invoice_line_allocations')
          .select('invoice_id, line_no, net_amount, category_id, scope_id, project_id')
          .in('invoice_id', chunk)
          .order('invoice_id')
          .order('line_no')
          .range(a, b),
      )),
    )
  }
  const linesByInvoice = new Map<string, Row[]>()
  for (const l of lines) {
    const k = String(l.invoice_id)
    if (!linesByInvoice.has(k)) linesByInvoice.set(k, [])
    linesByInvoice.get(k)!.push(l)
  }

  const items: CostItem[] = []
  const make = (
    inv: Row,
    net: number,
    categoryId: string | null,
    projectId: string | null,
    scopeId: string | null,
  ): CostItem => {
    const cat = categoryId ? catById.get(categoryId) : undefined
    const cs = categoryId ? settings.get(categoryId) : undefined
    const date = String(inv.issue_date)
    return {
      invoice_id: String(inv.id),
      invoice_number: str(inv.invoice_number),
      seller_name: str(inv.seller_name),
      date,
      start: str(inv.spread_start) ?? date,
      net,
      category_id: categoryId,
      scope_id: scopeId,
      project_id: projectId,
      spread: resolveSpread(
        { mode: str(inv.cost_spread), months: num(inv.spread_months) || null },
        { mode: str(cs?.cost_spread), months: num(cs?.spread_months) || null, name: cat?.name ?? null },
      ),
    }
  }
  for (const inv of live) {
    const ls = inv.cost_split ? linesByInvoice.get(String(inv.id)) : undefined
    // Faktury walutowe: kwoty w PLN (kurs NBP); pozycje podziału przeliczamy tym samym kursem
    const netPln = num(inv.net_pln ?? inv.net_amount)
    const fx = num(inv.net_amount) ? netPln / num(inv.net_amount) : 1
    if (ls?.length) {
      for (const l of ls)
        items.push({
          ...make(inv, num(l.net_amount) * fx, str(l.category_id), str(l.project_id), str(l.scope_id)),
          split: true,
        })
    } else {
      items.push(make(inv, netPln, str(inv.category_id), str(inv.project_id), str(inv.scope_id)))
    }
  }
  return {
    items,
    categories: categories.map(c => {
      const cs = settings.get(c.id)
      const eff = resolveSpread(null, {
        mode: str(cs?.cost_spread),
        months: num(cs?.spread_months) || null,
        name: c.name,
      })
      return { id: c.id, name: c.name, color: c.color, archived: c.archived, spread: eff }
    }),
    scopes: scopes.map(sc => ({ id: sc.id, name: sc.name, color: sc.color, archived: sc.archived })),
  }
}

/** Przychody netto projektów: faktury sprzedaży z aplikacji (bez anulowanych i proform) i z KSeF (bez duplikatów). */
export async function loadProjectRevenues(companyId: string, projectIds: string[]) {
  if (!projectIds.length) return []
  const supabase = createServiceRoleClient()
  const [app, ksef] = await Promise.all([
    all((a, b) =>
      supabase
        .from('sales_invoices')
        .select('id, project_id, net_total, currency, exchange_rate, ksef_number')
        .eq('company_id', companyId)
        .in('project_id', projectIds)
        .neq('status', 'cancelled')
        .neq('kind', 'PRO')
        .order('id')
        .range(a, b),
    ),
    all((a, b) =>
      supabase
        .from('ksef_imported_invoices')
        .select('id, project_id, net_amount, net_pln, ksef_number, review_status')
        .eq('company_id', companyId)
        .in('project_id', projectIds)
        .eq('subject_type', 'Subject1')
        .order('id')
        .range(a, b),
    ),
  ])
  const own = new Set(app.map(r => str(r.ksef_number)).filter(Boolean))
  const toPln = (r: Row) => {
    const net = num(r.net_total)
    const cur = str(r.currency) ?? 'UAH'
    const rate = num(r.exchange_rate)
    return cur !== 'UAH' && rate > 0 ? Math.round(net * rate * 100) / 100 : net
  }
  return [
    ...app.map(r => ({ project_id: String(r.project_id), net: toPln(r) })),
    ...ksef
      .filter(r => r.review_status !== 'hidden' && !(str(r.ksef_number) && own.has(str(r.ksef_number))))
      .map(r => ({ project_id: String(r.project_id), net: num(r.net_pln ?? r.net_amount) })),
  ]
}
