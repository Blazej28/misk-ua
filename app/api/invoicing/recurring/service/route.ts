import { DEFAULT_VAT_RATE } from '@/lib/country'
import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel, filterAccessibleCompanyIds } from '@/lib/auth/company-access'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { getVatRate, isVatRateCode } from '@/lib/invoicing/vat'
import { serviceInvoiceLines, type ServiceItem } from '@/lib/invoicing/recurring'
import { isServiceSource, isVariable, SOURCE_BY_KEY } from '@/lib/invoicing/service-sources'
import { openConflicts } from '@/lib/invoicing/service-periods'
import { isScheduleTaken, loadSchedule, SCHEDULE_TAKEN, scheduleFields, weeklyVariableError } from '../shared'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * Cykliczna faktura za usługi biura: wystawca to firma biura (księgowej), nabywca to firma-klient
 * z aplikacji. Ustawia ją księgowa (w trybie księgowej) albo superadmin, na kafelku klienta w „Moi klienci”.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Księgowa/superadmin z dostępem do firmy-klienta (panel księgowej). */
async function guardClient(clientId: string | null | undefined) {
  const p = await requireAccountantPanel()
  if (p.error) return { error: p.error }
  if (!clientId) return { error: NextResponse.json({ error: 'Brak firmy-klienta' }, { status: 400 }) }
  if (p.scope !== null && !p.scope.includes(clientId)) {
    return { error: NextResponse.json({ error: 'Brak dostępu do firmy-klienta' }, { status: 403 }) }
  }
  return { user: p.user }
}

function cleanItems(raw: unknown, allowEmpty = false, label = 'Pozycja'): ServiceItem[] | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Nieprawidłowa lista pozycji' }
  if (raw.length === 0 && !allowEmpty) return { error: 'Dodaj co najmniej jedną pozycję' }
  if (raw.length > 20) return { error: 'Najwyżej 20 pozycji' }
  const out: ServiceItem[] = []
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 512) : ''
    const quantity = Number(String(o.quantity ?? 1).replace(',', '.'))
    const price = Number(String(o.unit_price ?? '').replace(',', '.'))
    const vat = String(o.vat_rate ?? DEFAULT_VAT_RATE)
    const source = isServiceSource(o.source) ? o.source : 'fixed'
    const variable = isVariable(source)
    const included = Number(String(o.included ?? 0).replace(',', '.'))
    if (variable && (!Number.isFinite(included) || included < 0))
      return { error: `${label} ${i + 1}: nieprawidłowa liczba w abonamencie` }
    if (!name) return { error: `${label} ${i + 1}: podaj nazwę usługi` }
    if (!variable && (!Number.isFinite(quantity) || quantity <= 0))
      return { error: `${label} ${i + 1}: nieprawidłowa ilość` }
    if (!Number.isFinite(price) || price < 0) return { error: `${label} ${i + 1}: nieprawidłowa cena` }
    if (!isVatRateCode(vat)) return { error: `${label} ${i + 1}: nieznana stawka VAT` }
    out.push({
      name,
      quantity: variable ? 1 : Math.round(quantity * 10000) / 10000,
      unit:
        typeof o.unit === 'string' && o.unit.trim()
          ? o.unit.trim().slice(0, 20)
          : (SOURCE_BY_KEY.get(source)?.unit ?? 'usł.'),
      unit_price: Math.round(price * 100) / 100,
      vat_rate: getVatRate(vat).code,
      ...(variable ? { source, included: Math.round(included * 100) / 100 } : {}),
    })
  }
  return out
}

/** Pola wspólne dla POST i PUT: pozycje, e-mail nabywcy, podstawa zwolnienia. */
function serviceFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | { error: string } {
  const out: Record<string, unknown> = {}
  if (!partial || 'items' in b) {
    const items = cleanItems(b.items)
    if ('error' in items) return items
    out.service_items = items
    const zw =
      items.some(i => i.vat_rate === 'zw') ||
      (Array.isArray(b.extra_items) && b.extra_items.some(i => (i as { vat_rate?: string })?.vat_rate === 'zw'))
    const basis = typeof b.exemption_basis === 'string' ? b.exemption_basis.trim().slice(0, 256) : ''
    if (zw && !basis) return { error: 'Podaj podstawę zwolnienia z VAT (np. art. 113 ust. 1 ustawy o VAT)' }
    out.service_exemption_basis = zw ? basis : null
  }
  // Ceny w cenniku NETTO albo BRUTTO; brak pola przy zmianie = bez zmiany trybu
  if ('price_mode' in b) {
    if (b.price_mode !== 'net' && b.price_mode !== 'gross') return { error: 'Wybierz ceny NETTO albo BRUTTO' }
    out.service_price_mode = b.price_mode
  }
  if ('extra_items' in b) {
    const extra = cleanItems(b.extra_items, true, 'Pozycja jednorazowa')
    if ('error' in extra) return extra
    out.extra_items = extra.map(({ source: _s, included: _i, ...e }) => e)
  }
  if (!partial || 'buyer_email' in b) {
    const email = typeof b.buyer_email === 'string' ? b.buyer_email.trim() : ''
    if (
      email &&
      !email
        .split(/[\s,;]+/)
        .filter(Boolean)
        .every(e => EMAIL.test(e))
    )
      return { error: 'Nieprawidłowy e-mail klienta' }
    out.buyer_email = email || null
  }
  return out
}

/** Podgląd najbliższej faktury: pozycje z ilościami policzonymi za okres rozliczenia (do dziś). */
async function preview(id: string) {
  const s = await loadSchedule(id)
  if (!s || !s.buyer_company_id) return apiError(404, 'schedule_not_found')
  const c = await guardClient(s.buyer_company_id)
  if (c.error) return c.error
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'recurring')
  if (g.error) return g.error
  try {
    const { lines, months, pending } = await serviceInvoiceLines(s, s.next_run)
    return NextResponse.json(
      { issue_date: s.next_run, lines, months, pending },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** GET ?client_company_id=… — harmonogramy usług dla klienta, z firm-wystawców, do których masz dostęp. */
export async function GET(request: NextRequest) {
  const previewId = request.nextUrl.searchParams.get('preview')
  if (previewId) return preview(previewId)
  const clientId = request.nextUrl.searchParams.get('client_company_id')
  const g = await guardClient(clientId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('recurring_invoices')
    .select('*')
    .eq('buyer_company_id', clientId!)
    .is('template_invoice_id', null)
    .order('created_at')
  if (error) return dbError(error.message)
  const sellers = await filterAccessibleCompanyIds(g.user, [...new Set((data ?? []).map(r => r.company_id as string))])
  const rows = (data ?? []).filter(r => sellers.includes(r.company_id))
  const ids = [...new Set(rows.map(r => r.company_id as string))]
  const lastIds = rows.map(r => r.last_invoice_id).filter(Boolean) as string[]
  const [{ data: comps }, { data: invs }, conflicts] = await Promise.all([
    ids.length
      ? supabase.from('companies').select('id, name').in('id', ids)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    lastIds.length
      ? supabase.from('sales_invoices').select('id, number, status').in('id', lastIds)
      : Promise.resolve({ data: [] as { id: string; number: string | null; status: string }[] }),
    openConflicts(rows as { id: string; next_run: string }[]),
  ])
  const compById = new Map((comps ?? []).map(c => [c.id, c]))
  const invById = new Map((invs ?? []).map(i => [i.id, i]))
  return NextResponse.json({
    schedules: rows.map(r => ({
      ...r,
      seller: compById.get(r.company_id) ?? null,
      last_invoice: r.last_invoice_id ? (invById.get(r.last_invoice_id) ?? null) : null,
      conflict: conflicts[r.id] ?? null,
    })),
  })
}

/** POST — nowy harmonogram: { seller_company_id, client_company_id, items, buyer_email?, exemption_basis?, …ustawienia } */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const sellerId = typeof body.seller_company_id === 'string' ? body.seller_company_id : ''
  const clientId = typeof body.client_company_id === 'string' ? body.client_company_id : ''
  const c = await guardClient(clientId)
  if (c.error) return c.error
  if (!sellerId) return NextResponse.json({ error: 'Wybierz firmę biura, która wystawia fakturę' }, { status: 400 })
  if (sellerId === clientId)
    return NextResponse.json({ error: 'Firma nie może wystawić faktury sama sobie' }, { status: 400 })
  const g = await guardCompany(sellerId, 'invoices', undefined, 'recurring', true)
  if (g.error) return g.error

  const supabase = createServiceRoleClient()
  const { data: client } = await supabase
    .from('companies')
    .select('id, name, nip')
    .eq('id', clientId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!client) return NextResponse.json({ error: 'Nie znaleziono firmy-klienta' }, { status: 404 })
  if (!client.nip) return NextResponse.json({ error: 'Firma-klient nie ma NIP-u w karcie firmy' }, { status: 400 })

  const f = scheduleFields(body)
  if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 })
  const sf = serviceFields(body, false)
  if ('error' in sf) return NextResponse.json({ error: sf.error }, { status: 400 })
  const weekly = weeklyVariableError({ ...f, ...sf })
  if (weekly) return NextResponse.json({ error: weekly }, { status: 400 })
  delete f.usage_company_id
  delete f.usage_items
  const { data, error } = await supabase
    .from('recurring_invoices')
    .insert({
      ...f,
      ...sf,
      company_id: sellerId,
      buyer_company_id: clientId,
      template_invoice_id: null,
      name: f.name ?? `Usługi księgowe: ${client.name}`,
      created_by: g.user.id,
    })
    .select()
    .single()
  if (isScheduleTaken(error)) return NextResponse.json({ error: SCHEDULE_TAKEN }, { status: 409 })
  if (error) return dbError(error.message)
  return NextResponse.json({ schedule: data })
}

/** PUT — zmiana harmonogramu usług: { id, items?, buyer_email?, exemption_basis?, …ustawienia } */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const s = await loadSchedule(String(body.id ?? ''))
  if (!s || !s.buyer_company_id) return apiError(404, 'schedule_not_found')
  const c = await guardClient(s.buyer_company_id)
  if (c.error) return c.error
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'recurring', true)
  if (g.error) return g.error
  const { id: _id, ...rest } = body
  const f = scheduleFields(rest, true)
  if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 })
  const sf = serviceFields(rest, true)
  if ('error' in sf) return NextResponse.json({ error: sf.error }, { status: 400 })
  const weekly = weeklyVariableError({ ...s, ...f, ...sf })
  if (weekly) return NextResponse.json({ error: weekly }, { status: 400 })
  if (f.name === null) delete f.name
  delete f.usage_company_id
  delete f.usage_items
  const { data, error } = await createServiceRoleClient()
    .from('recurring_invoices')
    .update({ ...f, ...sf })
    .eq('id', s.id)
    .select()
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ schedule: data })
}
