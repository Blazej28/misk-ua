import { HOME_CURRENCY } from '@/lib/country'
import { round2 } from '@/lib/utils'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { providerDef, shiftMonth, type ServiceCost, type ServiceInvoice } from './core'
import {
  billGroups,
  costInCurrency,
  planSplit,
  sameBill,
  sellerIsProvider,
  SPLIT_LINE_BASE,
  splitInvoice,
  type InvoiceSplitData,
} from './invoice-split-core'
import { monthRate, saveMonthCost, toCost, type ServiceRow } from './server'
import { todayInCountry } from '@/lib/today'

/** Faktury z Zakupów przy usługach projektów informatycznych: propozycja podziału, zapis i odłączenie. */

const db = () => createServiceRoleClient()

const INVOICE_COLUMNS =
  'id, company_id, subject_type, review_status, private_status, invoice_number, seller_name, issue_date, net_amount, gross_amount, currency, exchange_rate, project_id, cost_split, category_id, scope_id'
export interface PurchaseRow {
  id: string
  company_id: string
  subject_type: string | null
  review_status: string | null
  private_status: string | null
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  net_amount: number
  gross_amount: number
  currency: string | null
  exchange_rate: number | null
  project_id: string | null
  cost_split: boolean
  category_id: string | null
  scope_id: string | null
}

const isLive = (i: PurchaseRow) =>
  i.subject_type === 'Subject2' && !['hidden', 'rejected'].includes(i.review_status ?? '') && !i.private_status
const currencyOfInvoice = (i: PurchaseRow) => i.currency || HOME_CURRENCY

export async function loadPurchase(id: string): Promise<PurchaseRow | null> {
  const { data } = await db().from('ksef_imported_invoices').select(INVOICE_COLUMNS).eq('id', id).maybeSingle()
  const row = data as PurchaseRow | null
  return row && isLive(row) ? row : null
}

/** Usługi trwających projektów firmy. */
async function companyServices(companyId: string): Promise<ServiceRow[]> {
  const { data, error } = await allRows(
    db()
      .from('project_services')
      .select('*, projects!inner(status)')
      .eq('company_id', companyId)
      .eq('projects.status', 'active')
      .order('created_at'),
  )
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as ServiceRow[]
}

async function monthCosts(serviceIds: string[], month: string): Promise<ServiceCost[]> {
  const { data, error } = await rowsIn(serviceIds, part =>
    db().from('project_service_costs').select('*').in('service_id', part).eq('month', `${month}-01`),
  )
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map(toCost)
}

/** Co pokazać w oknie: portale, faktury z okolic miesiąca (najpierw pasujące) i proponowany podział wybranej. */
export async function loadInvoiceSplit(
  companyId: string,
  q: { serviceId: string | null; month: string | null; invoiceId: string | null },
): Promise<InvoiceSplitData> {
  const [all, projectRows, preset] = await Promise.all([
    companyServices(companyId),
    allRows(db().from('projects').select('id, name').eq('company_id', companyId).eq('status', 'active').order('name')),
    q.invoiceId ? loadPurchase(q.invoiceId) : null,
  ])
  if (projectRows.error) throw new Error(projectRows.error.message)
  const current = preset?.company_id === companyId ? preset : null
  const groups = billGroups(all)
  const asked = all.find(s => s.id === q.serviceId)
  const service =
    asked ??
    all.find(s => groups.some(g => g.id === s.id) && sellerIsProvider(current?.seller_name, s)) ??
    all.find(s => s.id === groups[0]?.id) ??
    null
  // Faktura z pierwszych dni miesiąca dotyczy zwykle miesiąca poprzedniego
  const issued = current?.issue_date ?? todayInCountry()
  const month = q.month ?? shiftMonth(issued.slice(0, 7), Number(issued.slice(8, 10)) <= 10 ? -1 : 0)

  const near = await allRows(
    db()
      .from('ksef_imported_invoices')
      .select(INVOICE_COLUMNS)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .gte('issue_date', `${month}-01`)
      .lt('issue_date', `${shiftMonth(month, 3)}-01`)
      .gt('net_amount', 0)
      .order('issue_date'),
  )
  if (near.error) throw new Error(near.error.message)
  const candidates = ((near.data ?? []) as unknown as PurchaseRow[]).filter(isLive)
  if (current && !candidates.some(i => i.id === current.id)) candidates.unshift(current)
  const matches = (i: PurchaseRow) => !!service && sellerIsProvider(i.seller_name, service)
  candidates.sort((a, b) => Number(matches(b)) - Number(matches(a)))
  // Bez wskazanej faktury proponujemy tylko pasującą do portalu i jeszcze nieprzypisaną
  const invoice = current ?? candidates.find(i => matches(i) && !i.project_id && !i.cost_split) ?? null

  const together = service ? all.filter(s => sameBill(service, s)) : []
  const costs = await monthCosts(
    together.map(s => s.id),
    month,
  )
  // Projekty z kosztem w tym miesiącu i projekt, z którego otwarto okno
  const projectIds = [
    ...new Set(
      together
        .filter(s => costs.some(c => c.service_id === s.id && c.amount > 0) || s.id === asked?.id)
        .map(s => s.project_id),
    ),
  ]
  const currency = invoice ? currencyOfInvoice(invoice) : HOME_CURRENCY
  const rate =
    currency === HOME_CURRENCY ? 1 : Number(invoice?.exchange_rate) || (await monthRate(currency, month)) || null
  const perProject = projectIds.map(project_id => {
    const values = together
      .filter(s => s.project_id === project_id)
      .flatMap(s => costs.filter(c => c.service_id === s.id))
      .map(c => costInCurrency(c, currency, rate))
      .filter((v): v is number => v !== null)
    return { project_id, cost: values.length ? round2(values.reduce((a, b) => a + b, 0)) : null }
  })
  return {
    groups,
    service_id: service
      ? (groups.find(g =>
          sameBill(
            service,
            all.find(s => s.id === g.id)!,
          ),
        )?.id ?? null)
      : null,
    month,
    invoices: candidates.map(i => ({
      id: i.id,
      number: i.invoice_number,
      seller: i.seller_name,
      issue_date: i.issue_date,
      net: Number(i.net_amount),
      gross: Number(i.gross_amount),
      currency: currencyOfInvoice(i),
      suggested: matches(i),
      assigned: !!i.project_id || i.cost_split,
    })),
    invoice_id: invoice?.id ?? null,
    rows: invoice ? planSplit(Number(invoice.net_amount), perProject) : perProject.map(p => ({ ...p, net: 0 })),
    projects: (projectRows.data ?? []) as { id: string; name: string }[],
  }
}

/** Zapisuje podział i łączy fakturę z usługami tych projektów. Zwraca komunikat błędu do pokazania albo null. */
export async function applyInvoiceSplit(
  invoice: PurchaseRow,
  o: { serviceId: string; month: string; shares: { project_id: string; net: number }[]; userId: string },
): Promise<string | null> {
  const services = await companyServices(invoice.company_id)
  const service = services.find(s => s.id === o.serviceId)
  if (!service) return 'Nie znaleziono usługi'
  const net = Number(invoice.net_amount)
  const r = splitInvoice({ net, gross: Number(invoice.gross_amount) }, o.shares)
  if ('error' in r) return r.error
  const ids = r.parts.flatMap(p => (p.project_id ? [p.project_id] : []))
  const found = await rowsIn(ids, part =>
    db().from('projects').select('id').eq('company_id', invoice.company_id).in('id', part),
  )
  if (found.error) throw new Error(found.error.message)
  if ((found.data ?? []).length !== ids.length) return 'Nie znaleziono projektu'

  const now = new Date().toISOString()
  const whole = r.parts.length === 1 ? r.parts[0].project_id : null
  const label = service.provider === 'other' ? service.name : providerDef(service.provider).label
  const rows = whole
    ? []
    : r.parts.map((p, i) => ({
        company_id: invoice.company_id,
        invoice_id: invoice.id,
        line_no: SPLIT_LINE_BASE + i + 1,
        name: p.project_id
          ? `${label} ${o.month}: ${p.percent}% faktury`
          : `${label} ${o.month}: reszta faktury (${p.percent}%)`,
        net_amount: p.net,
        gross_amount: p.gross,
        project_id: p.project_id,
        category_id: invoice.category_id,
        scope_id: invoice.scope_id,
        updated_at: now,
      }))
  // Najpierw nowe części, potem usunięcie starych: przerwany zapis nie gubi kosztu faktury
  if (rows.length) await must(db().from('invoice_line_allocations').upsert(rows, { onConflict: 'invoice_id,line_no' }))
  const old = db().from('invoice_line_allocations').delete().eq('invoice_id', invoice.id)
  await must(rows.length ? old.not('line_no', 'in', `(${rows.map(x => x.line_no).join(',')})`) : old)
  await must(
    db()
      .from('ksef_imported_invoices')
      .update({ cost_split: !whole, project_id: whole, project_ai: false, updated_at: now })
      .eq('id', invoice.id),
  )

  // Powiązanie z usługami: te z kosztem w miesiącu, a gdy projekt nie ma żadnego – jedna, z kwotą z faktury
  const together = services.filter(s => sameBill(service, s) && ids.includes(s.project_id))
  const costs = await monthCosts(
    together.map(s => s.id),
    o.month,
  )
  const links: string[] = []
  for (const part of r.parts) {
    const own = together.filter(s => s.project_id === part.project_id)
    const priced = own.filter(s => costs.some(c => c.service_id === s.id))
    if (priced.length) links.push(...priced.map(s => s.id))
    else if (own.length) {
      const target = own.find(s => s.id === o.serviceId) ?? own[0]
      links.push(target.id)
      // Przy „Pobieraj automatycznie” kwotę dopisze portal, ręczna by go zablokowała
      if (target.cost_mode !== 'auto')
        await saveMonthCost(
          target,
          {
            month: o.month,
            amount: part.net,
            currency: currencyOfInvoice(invoice),
            note: `z faktury ${invoice.invoice_number ?? ''}`.trim(),
          },
          'manual',
          o.userId,
        )
    }
  }
  await must(db().from('project_service_invoices').delete().eq('invoice_id', invoice.id))
  if (links.length)
    await must(
      db()
        .from('project_service_invoices')
        .insert(
          links.map(service_id => ({
            service_id,
            month: `${o.month}-01`,
            invoice_id: invoice.id,
            company_id: invoice.company_id,
            created_by: o.userId,
          })),
        ),
    )
  return null
}

/** „Odłącz fakturę”: znika powiązanie z usługami i podział, faktura wraca do kosztu ogólnego. */
export async function detachInvoice(invoice: PurchaseRow) {
  await must(
    db()
      .from('ksef_imported_invoices')
      .update({ cost_split: false, project_id: null, updated_at: new Date().toISOString() })
      .eq('id', invoice.id),
  )
  await must(db().from('invoice_line_allocations').delete().eq('invoice_id', invoice.id))
  await must(db().from('project_service_invoices').delete().eq('invoice_id', invoice.id))
}

async function must(q: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await q
  if (error) throw new Error(error.message)
}

/** Faktury połączone z usługami projektu; kwota to obecna część faktury w tym projekcie (netto, w zł). */
export async function serviceInvoices(projectId: string, serviceIds: string[]): Promise<ServiceInvoice[]> {
  const links = await rowsIn(serviceIds, part =>
    db()
      .from('project_service_invoices')
      .select(
        'service_id, month, invoice_id, ksef_imported_invoices!inner(invoice_number, seller_name, review_status, net_amount, net_pln, project_id, cost_split)',
      )
      .in('service_id', part)
      .order('month'),
  )
  if (links.error) throw new Error(links.error.message)
  const rows = (links.data ?? []) as unknown as {
    service_id: string
    month: string
    invoice_id: string
    ksef_imported_invoices: {
      invoice_number: string | null
      seller_name: string | null
      review_status: string | null
      net_amount: number
      net_pln: number | null
      project_id: string | null
      cost_split: boolean
    }
  }[]
  const splitIds = [...new Set(rows.filter(r => r.ksef_imported_invoices.cost_split).map(r => r.invoice_id))]
  const parts = await rowsIn(splitIds, part =>
    db()
      .from('invoice_line_allocations')
      .select('invoice_id, net_amount')
      .eq('project_id', projectId)
      .in('invoice_id', part),
  )
  if (parts.error) throw new Error(parts.error.message)
  const mine = new Map<string, number>()
  for (const p of (parts.data ?? []) as { invoice_id: string; net_amount: number }[])
    mine.set(p.invoice_id, (mine.get(p.invoice_id) ?? 0) + Number(p.net_amount))
  return rows
    .filter(r => !['hidden', 'rejected'].includes(r.ksef_imported_invoices.review_status ?? ''))
    .map(r => {
      const i = r.ksef_imported_invoices
      const net = Number(i.net_amount) || 0
      const home = Number(i.net_pln ?? i.net_amount) || 0
      const part = i.cost_split ? (mine.get(r.invoice_id) ?? 0) : i.project_id === projectId ? net : 0
      return {
        service_id: r.service_id,
        month: r.month.slice(0, 7),
        invoice_id: r.invoice_id,
        number: i.invoice_number,
        seller: i.seller_name,
        net: round2(net ? (part * home) / net : 0),
        split: i.cost_split,
      }
    })
}
