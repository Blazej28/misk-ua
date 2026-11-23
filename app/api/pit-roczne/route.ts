import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { buildKpirBook } from '@/lib/kpir/book'
import { computePitYear } from '@/lib/kpir/settlement'
import { annualHealth, computeAnnual, type AnnualForm, type AnnualInput } from '@/lib/pit/annual'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const FORMS: AnnualForm[] = ['PIT-36', 'PIT-36L', 'PIT-28', 'PIT-37', 'PIT-38']
const MISSING_SQL = 'Najpierw uruchom skrypt SQL 043-zeznania-roczne.sql w Supabase.'

/**
 * GET /api/pit-roczne?company_id&year
 * Zapisane zeznania firmy (klienta) za rok i dane z działalności do podstawienia (KPiR / ewidencja,
 * składki, zaliczki należne), plus roczne rozliczenie składki zdrowotnej.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear() - 1)
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  const supabase = createServiceRoleClient()
  try {
    const [{ data: returns, error }, book] = await Promise.all([
      supabase.from('tax_returns').select('*').eq('company_id', companyId!).eq('year', year).order('created_at'),
      buildKpirBook(companyId!, year),
    ])
    const pit = computePitYear(book)
    const byRate: Record<string, number> = {}
    for (const m of book.months) for (const [k, v] of Object.entries(m.byRate)) byRate[k] = Math.round(((byRate[k] ?? 0) + v) * 100) / 100
    const invStart = book.settings.inventory_start ?? 0
    const invEnd = book.settings.inventory_end ?? 0
    const share = (book.settings.income_share ?? 100) / 100
    const business = {
      revenue: Math.round(pit.totals.revenue * share * 100) / 100,
      costs: Math.round((pit.totals.costs + invStart - invEnd) * share * 100) / 100,
      revenueByRate: Object.fromEntries(Object.entries(byRate).map(([k, v]) => [k, Math.round(v * share * 100) / 100])),
      social: book.settings.zus_deduct === false ? 0 : pit.totals.social,
      health: pit.totals.health,
      advancesPaid: pit.totals.advances,
      lossDeduction: book.settings.loss_deduction ?? 0,
    }
    const suggested: AnnualForm =
      book.company.tax_form === 'liniowy' ? 'PIT-36L' : book.company.tax_form === 'ryczalt' ? 'PIT-28' : book.company.tax_form === 'skala' ? 'PIT-36' : 'PIT-37'
    const health = pit.form
      ? annualHealth(pit.form, business.revenue - business.costs, business.social, business.revenue, pit.totals.health, year)
      : null
    return NextResponse.json({
      ready: !isMissingTable(error),
      returns: returns ?? [],
      business,
      suggested,
      health,
      company: book.company,
      settings: { owner_first_name: book.settings.owner_first_name, owner_last_name: book.settings.owner_last_name },
      canEdit: isAccountantFor(g.access),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/**
 * POST { company_id, action: 'save' | 'delete' | 'status', ... }
 * save: { id?, year, form, taxpayer_name, input } — wynik liczymy na serwerze tym samym silnikiem.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Zeznania przygotowuje księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json({ error: isMissingTable(err) ? MISSING_SQL : err?.message || 'Nie udało się zapisać' }, { status: isMissingTable(err) ? 409 : 500 })

  if (body.action === 'save') {
    const form = String(body.form) as AnnualForm
    const year = Number(body.year)
    if (!FORMS.includes(form)) return NextResponse.json({ error: 'Nieznany formularz' }, { status: 400 })
    if (!Number.isInteger(year)) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
    let result
    try {
      result = computeAnnual({ ...(body.input as AnnualInput), form, year })
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 })
    }
    const row = {
      company_id: companyId,
      year,
      form,
      taxpayer_name: String(body.taxpayer_name ?? '').trim() || null,
      input: body.input ?? {},
      result,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    }
    const q = body.id
      ? supabase.from('tax_returns').update(row).eq('id', String(body.id)).eq('company_id', companyId!).select('id').single()
      : supabase.from('tax_returns').insert({ ...row, created_by: userId }).select('id').single()
    const { data, error } = await q
    if (error) return fail(error)
    return NextResponse.json({ ok: true, id: data.id, result })
  }
  if (body.action === 'status') {
    const status = String(body.status)
    if (!['draft', 'ready', 'sent', 'accepted'].includes(status)) return NextResponse.json({ error: 'Nieznany status' }, { status: 400 })
    const { error } = await supabase
      .from('tax_returns')
      .update({ status, upo_number: String(body.upo_number ?? '').trim() || null, sent_at: status === 'sent' || status === 'accepted' ? new Date().toISOString() : null, updated_by: userId, updated_at: new Date().toISOString() })
      .eq('id', String(body.id ?? ''))
      .eq('company_id', companyId!)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'delete') {
    const { error } = await supabase.from('tax_returns').delete().eq('id', String(body.id ?? '')).eq('company_id', companyId!)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}
