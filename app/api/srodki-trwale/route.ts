import { apiError } from '@/lib/http/api-errors'
import { belongsToCompany } from '@/lib/db/belongs'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { assetsYear, isDepreciable, loadAssets } from '@/lib/assets/server'
import { assetCandidates, EQUIPMENT_THRESHOLD } from '@/lib/assets/candidates'
import { depreciationPlan, dualPlan, hasBookPlan } from '@/lib/assets/depreciation'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MISSING_SQL = 'Najpierw uruchom skrypty SQL 042-srodki-trwale.sql i 127-ewidencja-wyposazenia.sql w Supabase.'

/**
 * GET /api/srodki-trwale?company_id&year[&asset_id]
 * Ewidencja środków trwałych i WNiP z odpisami w roku; z asset_id: pełny plan amortyzacji składnika.
 * Dodatkowo ewidencja wyposażenia (powyżej 1 500 zł) i propozycje z faktur zakupowych z KSeF.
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
      return NextResponse.json({
        asset: a,
        plan: depreciationPlan(a),
        dual: hasBookPlan(a) || (a.cost_limit ?? 0) > 0 ? dualPlan(a) : null,
      })
    }
    const supabase = createServiceRoleClient()
    // Propozycje: zakupy z roku (pozycje faktur ponad 1 500 zł) i faktury oznaczone jako „Środek trwały”
    const [{ data: invoices }, { data: skips }] = await Promise.all([
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, ksef_number, issue_date, booking_date, seller_name, net_amount, vat_amount, net_pln, vat_pln, gross_amount, vat_deduction, kpir_category, xml_content',
        )
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject2')
        .gte('issue_date', `${year}-01-01`)
        .lte('issue_date', `${year}-12-31`)
        .or(`kpir_category.eq.fixed_asset,gross_amount.gt.${EQUIPMENT_THRESHOLD}`)
        .order('issue_date', { ascending: false })
        .limit(400),
      supabase.from('fixed_asset_skips').select('ksef_invoice_id, line_no').eq('company_id', companyId!),
    ])
    const taken = new Set<string>()
    for (const a of assets) if (a.ksef_invoice_id) taken.add(`${a.ksef_invoice_id}:${a.ksef_line_no ?? ''}`)
    for (const k of skips ?? []) taken.add(`${k.ksef_invoice_id}:${k.line_no ?? ''}`)
    const yStart = `${year}-01-01`
    const yEnd = `${year}-12-31`
    const equipment = assets
      .filter(a => a.kind === 'wyp')
      .filter(
        a =>
          (a.acquisition_date || a.commissioning_date) <= yEnd && (!a.liquidation_date || a.liquidation_date >= yStart),
      )
      .sort((a, b) =>
        (a.acquisition_date || a.commissioning_date).localeCompare(b.acquisition_date || b.commissioning_date),
      )
    return NextResponse.json(
      {
        ready,
        year,
        rows: assetsYear(assets.filter(isDepreciable), year),
        equipment,
        candidates: assetCandidates(invoices ?? [], taken),
        canEdit: isAccountantFor(g.access),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

const amount = (v: unknown) => {
  const n = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN
}
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

function bookPlanFields(kind: string, a: Record<string, unknown>): Record<string, unknown> {
  const m = String(a.book_method ?? '')
  if (kind === 'wyp' || !['linear', 'degressive', 'one_time', 'none'].includes(m))
    return { book_method: null, book_rate: null, book_degressive_factor: null, book_opening_depreciation: null }
  const rate = amount(a.book_rate)
  const opening = amount(a.book_opening_depreciation)
  return {
    book_method: m,
    book_rate: Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : 0,
    book_degressive_factor: m === 'degressive' ? Math.min(2, Math.max(1, amount(a.book_degressive_factor) || 2)) : null,
    book_opening_depreciation:
      Number.isFinite(opening) && String(a.book_opening_depreciation ?? '').trim() !== '' ? opening : null,
  }
}

/**
 * POST { company_id, action: save | delete | improve | skip, ... }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access))
    return NextResponse.json({ error: 'Ewidencję środków trwałych prowadzi księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json(
      { error: isMissingTable(err) ? MISSING_SQL : safeErrorText(err?.message) || 'Nie udało się zapisać' },
      { status: isMissingTable(err) ? 409 : 500 },
    )

  switch (body.action) {
    case 'save': {
      const a = (body.asset ?? {}) as Record<string, unknown>
      const name = String(a.name ?? '').trim()
      if (!name) return NextResponse.json({ error: 'Podaj nazwę składnika' }, { status: 400 })
      // wyposażenie: wystarczy data nabycia
      if (a.kind === 'wyp' && !isDate(a.commissioning_date) && isDate(a.acquisition_date))
        a.commissioning_date = a.acquisition_date
      if (!isDate(a.commissioning_date))
        return NextResponse.json(
          { error: a.kind === 'wyp' ? 'Podaj datę nabycia' : 'Podaj datę przyjęcia do używania' },
          { status: 400 },
        )
      const value = amount(a.initial_value)
      if (!(value >= 0)) return NextResponse.json({ error: 'Podaj wartość początkową' }, { status: 400 })
      const kind = a.kind === 'wnip' ? 'wnip' : a.kind === 'wyp' ? 'wyp' : 'st'
      // wyposażenie: bez amortyzacji (koszt idzie z faktury)
      const method =
        kind === 'wyp'
          ? 'none'
          : ['linear', 'degressive', 'one_time', 'none'].includes(String(a.method))
            ? String(a.method)
            : 'linear'
      const rate = kind === 'wyp' ? 0 : amount(a.rate)
      if (method !== 'none' && method !== 'one_time' && !(rate > 0 && rate <= 100))
        return NextResponse.json({ error: 'Podaj stawkę amortyzacji (%)' }, { status: 400 })
      if (
        ['linear', 'degressive'].includes(String(a.book_method ?? '')) &&
        !(amount(a.book_rate) > 0 && amount(a.book_rate) <= 100)
      )
        return NextResponse.json({ error: 'Podaj stawkę amortyzacji bilansowej (%)' }, { status: 400 })
      // Faktura zakupu tylko z tej firmy
      if (
        a.ksef_invoice_id &&
        !(await belongsToCompany('ksef_imported_invoices', String(a.ksef_invoice_id), companyId!))
      )
        return apiError(404, 'invoice_not_found')
      const row: Record<string, unknown> = {
        company_id: companyId,
        kind,
        name: name.slice(0, 300),
        inventory_number: String(a.inventory_number ?? '').trim() || null,
        kst: String(a.kst ?? '').trim() || null,
        acquisition_date: isDate(a.acquisition_date) ? a.acquisition_date : null,
        commissioning_date: a.commissioning_date,
        document_number: String(a.document_number ?? '').trim() || null,
        ksef_invoice_id: a.ksef_invoice_id || null,
        ksef_line_no: a.ksef_invoice_id ? String(a.ksef_line_no ?? '').trim() || null : null,
        initial_value: value,
        method,
        rate: Number.isFinite(rate) ? rate : 0,
        degressive_factor: method === 'degressive' ? Math.min(2, Math.max(1, amount(a.degressive_factor) || 2)) : null,
        opening_depreciation: amount(a.opening_depreciation) || 0,
        opening_month: /^\d{4}-\d{2}$/.test(String(a.opening_month ?? '')) ? a.opening_month : null,
        cost_limit: amount(a.cost_limit) > 0 ? amount(a.cost_limit) : null,
        // Plan bilansowy (UoR), gdy inny niż podatkowy; puste = taki sam jak podatkowy
        ...bookPlanFields(kind, a),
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
      const { error } = await supabase
        .from('fixed_assets')
        .delete()
        .eq('id', String(body.id ?? ''))
        .eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'improve': {
      if (!isDate(body.change_date)) return NextResponse.json({ error: 'Podaj datę ulepszenia' }, { status: 400 })
      const v = amount(body.amount)
      if (!v) return NextResponse.json({ error: 'Podaj kwotę ulepszenia' }, { status: 400 })
      const { data: owner } = await supabase
        .from('fixed_assets')
        .select('id')
        .eq('id', String(body.asset_id ?? ''))
        .eq('company_id', companyId!)
        .maybeSingle()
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
    case 'skip': {
      // „Pomiń” propozycję z faktury (to nie jest wyposażenie ani środek trwały)
      const invoiceId = String(body.ksef_invoice_id ?? '')
      const { data: inv } = await supabase
        .from('ksef_imported_invoices')
        .select('id')
        .eq('id', invoiceId)
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!inv) return apiError(404, 'invoice_not_found')
      const { error } = await supabase.from('fixed_asset_skips').upsert(
        {
          company_id: companyId,
          ksef_invoice_id: invoiceId,
          line_no: String(body.line_no ?? ''),
          skipped_by: userId,
        },
        { onConflict: 'company_id,ksef_invoice_id,line_no' },
      )
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    default:
      return apiError(400, 'unknown_action')
  }
}
