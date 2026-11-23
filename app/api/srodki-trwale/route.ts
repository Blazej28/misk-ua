import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { assetsYear, loadAssets } from '@/lib/assets/server'
import { depreciationPlan } from '@/lib/assets/depreciation'

export const dynamic = 'force-dynamic'

const MISSING_SQL = 'Najpierw uruchom skrypt SQL 042-srodki-trwale.sql w Supabase (tabele ewidencji ŚT nie istnieją).'

/**
 * GET /api/srodki-trwale?company_id&year[&asset_id]
 * Ewidencja środków trwałych i WNiP z odpisami w roku; z asset_id: pełny plan amortyzacji składnika.
 * Dodatkowo faktury z KSeF oznaczone jako środek trwały, których jeszcze nie ma w ewidencji.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear())
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  try {
    const { assets, ready } = await loadAssets(companyId!)
    const assetId = sp.get('asset_id')
    if (assetId) {
      const a = assets.find(x => x.id === assetId)
      if (!a) return NextResponse.json({ error: 'Nie znaleziono składnika' }, { status: 404 })
      return NextResponse.json({ asset: a, plan: depreciationPlan(a) })
    }
    const supabase = createServiceRoleClient()
    const linked = new Set(assets.map(a => a.ksef_invoice_id).filter(Boolean))
    const { data: candidates } = await supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, ksef_number, issue_date, booking_date, seller_name, net_amount, vat_amount, vat_deduction')
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject2')
      .eq('kpir_category', 'fixed_asset')
      .order('issue_date', { ascending: false })
      .limit(100)
    return NextResponse.json({
      ready,
      year,
      rows: assetsYear(assets, year),
      candidates: (candidates ?? []).filter(c => !linked.has(c.id)),
      canEdit: isAccountantFor(g.access),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

const amount = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN
}
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

/**
 * POST { company_id, action: save | delete | improve | delete_improvement, ... }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Ewidencję środków trwałych prowadzi księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json({ error: isMissingTable(err) ? MISSING_SQL : err?.message || 'Nie udało się zapisać' }, { status: isMissingTable(err) ? 409 : 500 })

  switch (body.action) {
    case 'save': {
      const a = (body.asset ?? {}) as Record<string, unknown>
      const name = String(a.name ?? '').trim()
      if (!name) return NextResponse.json({ error: 'Podaj nazwę składnika' }, { status: 400 })
      if (!isDate(a.commissioning_date)) return NextResponse.json({ error: 'Podaj datę przyjęcia do używania' }, { status: 400 })
      const value = amount(a.initial_value)
      if (!(value >= 0)) return NextResponse.json({ error: 'Podaj wartość początkową' }, { status: 400 })
      const method = ['linear', 'degressive', 'one_time', 'none'].includes(String(a.method)) ? String(a.method) : 'linear'
      const rate = amount(a.rate)
      if (method !== 'none' && method !== 'one_time' && !(rate > 0 && rate <= 100)) return NextResponse.json({ error: 'Podaj stawkę amortyzacji (%)' }, { status: 400 })
      const row: Record<string, unknown> = {
        company_id: companyId,
        kind: a.kind === 'wnip' ? 'wnip' : 'st',
        name: name.slice(0, 300),
        inventory_number: String(a.inventory_number ?? '').trim() || null,
        kst: String(a.kst ?? '').trim() || null,
        acquisition_date: isDate(a.acquisition_date) ? a.acquisition_date : null,
        commissioning_date: a.commissioning_date,
        document_number: String(a.document_number ?? '').trim() || null,
        ksef_invoice_id: a.ksef_invoice_id || null,
        initial_value: value,
        method,
        rate: Number.isFinite(rate) ? rate : 0,
        degressive_factor: method === 'degressive' ? Math.min(2, Math.max(1, amount(a.degressive_factor) || 2)) : null,
        opening_depreciation: amount(a.opening_depreciation) || 0,
        opening_month: /^\d{4}-\d{2}$/.test(String(a.opening_month ?? '')) ? a.opening_month : null,
        cost_limit: amount(a.cost_limit) > 0 ? amount(a.cost_limit) : null,
        liquidation_date: isDate(a.liquidation_date) ? a.liquidation_date : null,
        liquidation_reason: String(a.liquidation_reason ?? '').trim() || null,
        location: String(a.location ?? '').trim() || null,
        person_responsible: String(a.person_responsible ?? '').trim() || null,
        notes: String(a.notes ?? '').trim() || null,
        updated_at: new Date().toISOString(),
      }
      const q = a.id
        ? supabase.from('fixed_assets').update(row).eq('id', String(a.id)).eq('company_id', companyId!)
        : supabase.from('fixed_assets').insert({ ...row, created_by: userId })
      const { error } = await q
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete': {
      const { error } = await supabase.from('fixed_assets').delete().eq('id', String(body.id ?? '')).eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'improve': {
      if (!isDate(body.change_date)) return NextResponse.json({ error: 'Podaj datę ulepszenia' }, { status: 400 })
      const v = amount(body.amount)
      if (!v) return NextResponse.json({ error: 'Podaj kwotę ulepszenia' }, { status: 400 })
      const { data: owner } = await supabase.from('fixed_assets').select('id').eq('id', String(body.asset_id ?? '')).eq('company_id', companyId!).maybeSingle()
      if (!owner) return NextResponse.json({ error: 'Nie znaleziono składnika' }, { status: 404 })
      const { error } = await supabase.from('fixed_asset_changes').insert({
        company_id: companyId,
        asset_id: String(body.asset_id ?? ''),
        change_date: body.change_date,
        amount: v,
        document_number: String(body.document_number ?? '').trim() || null,
        note: String(body.note ?? '').trim() || null,
        created_by: userId,
      })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    default:
      return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
  }
}
