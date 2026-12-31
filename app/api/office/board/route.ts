import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { companyFormSummary } from '@/lib/tax-forms'
import {
  BOARD_COLUMNS,
  BOARD_TYPES,
  MARK_STATES,
  annualState,
  docsState,
  markPeriod,
  obligationState,
  upoState,
  type BoardKind,
  type CellState,
} from '@/lib/office/core'
import { officeRows, officeView } from '@/lib/office/office-rows'
import { inScope, officeCompanies, officeStaff } from '@/lib/office/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const KINDS = new Set(BOARD_COLUMNS.map(c => c.kind))

/**
 * GET /api/office/board?month=YYYY-MM — tablica statusów klientów biura za okres:
 * ZUS, dochodowy, VAT (zobowiązania wysłane i zapłacone), UPO (JPK; UPO oznacza się ręcznie),
 * roczne (zeznanie za poprzedni rok), komplet dokumentów (potwierdzenie klienta), opiekunowie i zapisane widoki.
 * Ręczne oznaczenie (office_status_marks) ma pierwszeństwo przed wyliczonym statusem.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
  const companies = await officeCompanies(u.scope).catch(e => safeErrorText((e as Error).message))
  if (typeof companies === 'string') return NextResponse.json({ error: companies }, { status: 500 })
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const year = Number(month.slice(0, 4))
  const supabase = createServiceRoleClient()
  const view = await officeView(u.user.id, ids, { all: u.scope === null })
  const [obl, jpk, returns, lists, marks, settings, views, staff] = await Promise.all([
    rowsIn(inIds, part =>
      supabase
        .from('tax_obligations')
        .select('company_id, tax_type, amount, paid_amount, due_date, status, sent_at, client_paid_at')
        .in('company_id', part)
        .eq('month', month),
    ),
    rowsIn(inIds, part =>
      supabase
        .from('jpk_files')
        .select('company_id')
        .in('company_id', part)
        .eq('year', year)
        .eq('month', Number(month.slice(5, 7))),
    ),
    rowsIn(inIds, part =>
      supabase
        .from('tax_returns')
        .select('company_id, status')
        .in('company_id', part)
        .eq('year', year - 1),
    ),
    supabase
      .from('monthly_checklists')
      .select('company_id, client_confirmed_complete, client_confirmed_at')
      .in('company_id', inIds)
      .eq('month', month),
    rowsIn(
      inIds,
      part =>
        supabase
          .from('office_status_marks')
          .select('company_id, period, kind, status, office_key, updated_by, updated_at')
          .in('company_id', part)
          .in('period', [month, String(year - 1)]),
      { key: ['company_id', 'period', 'kind', 'office_key'] },
    ),
    rowsIn(
      inIds,
      part =>
        supabase
          .from('office_client_settings')
          .select(
            'company_id, accountant_user_id, hr_user_id, tax_reminder_days, documents_reminder_day, office_key, updated_by, updated_at',
          )
          .in('company_id', part),
      { key: ['company_id', 'office_key'] },
    ),
    supabase
      .from('office_saved_views')
      .select('id, name, config')
      .eq('user_id', u.user.id)
      // Widoki list (Faktury itd., config.list) mają własny przycisk „Widoki” – na Tablicy statusów tylko jej widoki
      .is('config->list', null)
      .order('created_at'),
    officeStaff(ids),
  ])
  // Klient dwóch biur: tylko statusy i ustawienia tego biura
  const [myMarks, mySettings] = await Promise.all([
    officeRows(view, marks.data, m => `${m.company_id}|${m.period}|${m.kind}`),
    officeRows(view, settings.data, s => String(s.company_id)),
  ])
  const today = todayInCountry()
  const jpkSet = new Set((jpk.data ?? []).map(r => r.company_id as string))

  const rows = companies.map(c => {
    const ob = withEffectiveDue(obl.data)
      .filter(o => o.company_id === c.id)
      .map(o => ({ ...o, amount: Number(o.amount), paid_amount: Number(o.paid_amount || 0) }))
    const fromObl = (kind: 'zus' | 'income' | 'vat'): CellState => {
      const s = obligationState(
        ob.filter(o => BOARD_TYPES[kind].includes(o.tax_type)),
        today,
      )
      return s === 'none' ? 'todo' : s
    }
    const vatPayer = c.vat_payer !== false
    const auto: Record<BoardKind, CellState> = {
      zus: fromObl('zus'),
      income: fromObl('income'),
      vat: vatPayer ? fromObl('vat') : 'na',
      upo: upoState({ vatPayer, jpkGenerated: jpkSet.has(c.id) }),
      annual: annualState((returns.data ?? []).filter(r => r.company_id === c.id).map(r => r.status as string)),
      docs:
        docsState((lists.data ?? []).find(l => l.company_id === c.id)) === 'none'
          ? 'todo'
          : docsState((lists.data ?? []).find(l => l.company_id === c.id)),
    }
    const cells = Object.fromEntries(
      BOARD_COLUMNS.map(({ kind }) => {
        const m = myMarks.find(x => x.company_id === c.id && x.kind === kind && x.period === markPeriod(kind, month))
        return [kind, { state: (m?.status as CellState) ?? auto[kind], auto: auto[kind], manual: !!m }]
      }),
    )
    const s = mySettings.find(x => x.company_id === c.id)
    return {
      id: c.id,
      name: c.name,
      nip: c.nip,
      tax_form: companyFormSummary(c as Parameters<typeof companyFormSummary>[0]),
      accountant_user_id: s?.accountant_user_id ?? null,
      hr_user_id: s?.hr_user_id ?? null,
      settings: s ?? null,
      cells,
    }
  })
  return NextResponse.json(
    { month, companies: rows, staff, views: views.error ? [] : (views.data ?? []) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST
 *  { action: 'mark', company_id, month, kind, status } – ręczny status komórki (status null = wróć do wyliczonego);
 *  { action: 'view_save', name, config } – zapis widoku (filtry) dla zalogowanej osoby;
 *  { action: 'view_delete', id }.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  // Status komórki to dane klienta (zapis); widoki są własne osoby
  const u = await requireAccountantPanel({ write: body.action === 'mark' })
  if (u.error) return u.error
  const supabase = createServiceRoleClient()

  if (body.action === 'mark') {
    const companyId = String(body.company_id ?? '')
    const month = String(body.month ?? '')
    const kind = String(body.kind ?? '') as BoardKind
    if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')
    if (!MONTH_RE.test(month) || !KINDS.has(kind)) return apiError(400, 'invalid_data')
    const period = markPeriod(kind, month)
    const view = await officeView(u.user.id, u.scope ?? [companyId], { all: u.scope === null })
    const { data: saved, error: readError } = await supabase
      .from('office_status_marks')
      .select('office_key, updated_by, updated_at')
      .eq('company_id', companyId)
      .eq('period', period)
      .eq('kind', kind)
    if (readError)
      return NextResponse.json(
        { error: safeErrorText(readError.message) },
        { status: safeErrorStatus(readError.message) },
      )
    const mine = await officeRows(view, saved, r => String(r.office_key))
    if (body.status === null || body.status === undefined || body.status === '') {
      for (const r of mine) {
        const { error } = await supabase
          .from('office_status_marks')
          .delete()
          .eq('company_id', companyId)
          .eq('period', period)
          .eq('kind', kind)
          .eq('office_key', r.office_key)
        if (error)
          return NextResponse.json(
            { error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
      }
      return NextResponse.json({ ok: true })
    }
    if (!(MARK_STATES as readonly string[]).includes(body.status)) return apiError(400, 'unknown_status')
    const [shown] = await officeRows(view, mine, () => companyId)
    const { error } = await supabase.from('office_status_marks').upsert(
      {
        company_id: companyId,
        period,
        kind,
        office_key: shown?.office_key ?? view.key,
        status: body.status,
        updated_by: u.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,period,kind,office_key' },
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'view_save') {
    const name = String(body.name ?? '')
      .trim()
      .slice(0, 60)
    if (!name) return NextResponse.json({ error: 'Podaj nazwę widoku' }, { status: 400 })
    const config = body.config && typeof body.config === 'object' ? body.config : {}
    if (JSON.stringify(config).length > 4000) return NextResponse.json({ error: 'Widok jest za duży' }, { status: 400 })
    const { count } = await supabase
      .from('office_saved_views')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', u.user.id)
      .is('config->list', null)
    if ((count ?? 0) >= 30) return NextResponse.json({ error: 'Najwyżej 30 widoków' }, { status: 400 })
    const { data, error } = await supabase
      .from('office_saved_views')
      .insert({ user_id: u.user.id, name, config })
      .select('id, name, config')
      .single()
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ view: data })
  }

  if (body.action === 'view_delete') {
    const { error } = await supabase
      .from('office_saved_views')
      .delete()
      .eq('id', String(body.id ?? ''))
      .eq('user_id', u.user.id)
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }

  return apiError(400, 'unknown_action')
}
