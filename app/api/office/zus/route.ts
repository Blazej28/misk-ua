import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { companyFormSummary } from '@/lib/tax-forms'
import { dueDateFor } from '@/lib/office/core'
import { inScope, officeCompanies } from '@/lib/office/server'
import { pendingRegistrations } from '@/lib/zus/registration-data'
import { isPelStatus, parseAmount, zusDueDay, zusMonthState } from '@/lib/zus/status'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * GET /api/office/zus?month=YYYY-MM — ZUS klientów biura za okres: termin (15./20.), kwoty ZUS z „Składki i podatki klientów”,
 * deklaracja oznaczona jako wysłana do ZUS, pełnomocnictwo PEL i ostatni odczyt salda z eZUS.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'finance' })
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
  const companies = await officeCompanies(u.scope).catch(e => safeErrorText((e as Error).message))
  if (typeof companies === 'string') return NextResponse.json({ error: companies }, { status: 500 })
  const inIds = companies.length ? companies.map(c => c.id) : ['__none__']
  const supabase = createServiceRoleClient()
  const [obl, months, settings, balances] = await Promise.all([
    rowsIn(inIds, part =>
      supabase
        .from('tax_obligations')
        .select('company_id, tax_type, amount, paid_amount, due_date, status, sent_at, client_paid_at')
        .in('company_id', part)
        .eq('month', month)
        .in('tax_type', ['ZUS', 'ZUS_SPOLKA']),
    ),
    rowsIn(inIds, part => supabase.from('zus_months').select('*').in('company_id', part).eq('month', month), {
      key: 'company_id',
    }),
    rowsIn(
      inIds,
      part =>
        supabase
          .from('zus_client_settings')
          .select('company_id, pel_status, pel_person, pel_date, mzp_verified_at')
          .in('company_id', part),
      { key: 'company_id' },
    ),
    rowsIn(inIds, part =>
      supabase
        .from('zus_balances')
        .select('id, company_id, as_of, arrears, overpayment, source, file_name, note, created_at')
        .in('company_id', part)
        .order('as_of', { ascending: false })
        .order('created_at', { ascending: false }),
    ),
  ])
  const err = [obl, months, settings, balances].find(r => r.error)?.error
  if (err) return NextResponse.json({ error: safeErrorText(err?.message) }, { status: safeErrorStatus(err?.message) })
  const today = todayInCountry()

  // zgłoszenia ZUA / ZWUA do wysłania w okresie
  const pending = await pendingRegistrations(
    supabase,
    companies.map(c => c.id),
    [month],
  ).catch(() => new Map<string, number>())

  const rows = companies.map(c => {
    const ob = withEffectiveDue(obl.data)
      .filter(o => o.company_id === c.id)
      .map(o => ({ ...o, amount: Number(o.amount), paid_amount: Number(o.paid_amount || 0) }))
    const zm = (months.data ?? []).find(m => m.company_id === c.id) as
      { declared_at: string | null; kedu_generated_at?: string | null } | undefined
    const declared = zm?.declared_at ?? null
    const s = (settings.data ?? []).find(x => x.company_id === c.id)
    const b = (balances.data ?? []).find(x => x.company_id === c.id)
    const day = zusDueDay(c.legal_form)
    return {
      id: c.id,
      name: c.name,
      nip: c.nip,
      tax_form: companyFormSummary(c as Parameters<typeof companyFormSummary>[0]),
      due_day: day,
      due_date: ob.find(o => o.tax_type === 'ZUS')?.due_date ?? dueDateFor(month, day, 'ZUS'),
      amount: Math.round(ob.reduce((a, o) => a + o.amount, 0) * 100) / 100,
      paid: Math.round(ob.reduce((a, o) => a + o.paid_amount, 0) * 100) / 100,
      declared_at: declared,
      kedu_generated_at: zm?.kedu_generated_at ?? null,
      // JDG: DRA właściciela (z RCA, gdy są pracownicy); spółki: DRA i RCA za pracowników i zleceniobiorców
      kedu_possible:
        c.legal_form && c.legal_form !== 'jdg'
          ? true
          : ['skala', 'liniowy', 'ryczalt'].includes(String(c.tax_form ?? '')),
      state: zusMonthState(ob, !!declared, today),
      pel_status: s?.pel_status ?? null,
      pel_person: s?.pel_person ?? null,
      pel_date: s?.pel_date ?? null,
      registrations_pending: pending.get(c.id) ?? 0,
      // JDG płacąca ZUS z działalności: jednorazowo sprawdzić w eZUS miesiące Małego ZUS Plus
      mzp_to_verify:
        (!c.legal_form || c.legal_form === 'jdg') &&
        ['skala', 'liniowy', 'ryczalt'].includes(String(c.tax_form ?? '')) &&
        !(s as { mzp_verified_at?: string | null } | undefined)?.mzp_verified_at,
      balance: b ? { ...b, arrears: Number(b.arrears), overpayment: Number(b.overpayment) } : null,
    }
  })
  return NextResponse.json(
    { month, today, companies: rows, registrations_pending: [...pending.values()].reduce((a, n) => a + n, 0) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST
 *  { action: 'declared', company_id, month, value: boolean } – deklaracja za miesiąc wysłana do ZUS (albo cofnięcie);
 *  { action: 'pel', company_id, pel_status, pel_person?, pel_date? } – pełnomocnictwo PEL do ZUS;
 *  { action: 'balance', company_id, as_of, arrears, overpayment, source?, file_name?, note? } – zapis salda z eZUS;
 *  { action: 'balance_delete', company_id, id } – usunięcie błędnego odczytu.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'finance', write: true })
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')
  const supabase = createServiceRoleClient()

  if (body.action === 'declared') {
    const month = String(body.month ?? '')
    if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
    const { error } = body.value
      ? await supabase
          .from('zus_months')
          .upsert(
            { company_id: companyId, month, declared_at: new Date().toISOString(), declared_by: u.user.id },
            { onConflict: 'company_id,month' },
          )
      : await supabase
          .from('zus_months')
          .update({ declared_at: null, declared_by: null })
          .eq('company_id', companyId)
          .eq('month', month)
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'pel') {
    const status = body.pel_status === null || body.pel_status === '' ? null : body.pel_status
    if (status !== null && !isPelStatus(status))
      return NextResponse.json({ error: 'Nieznany stan pełnomocnictwa' }, { status: 400 })
    const date = body.pel_date ? String(body.pel_date) : null
    if (date && !DATE_RE.test(date)) return apiError(400, 'invalid_date')
    const { error } = await supabase.from('zus_client_settings').upsert(
      {
        company_id: companyId,
        pel_status: status,
        pel_person:
          String(body.pel_person ?? '')
            .trim()
            .slice(0, 120) || null,
        pel_date: date,
        updated_by: u.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id' },
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'balance') {
    const asOf = String(body.as_of ?? '')
    if (!DATE_RE.test(asOf) || Number.isNaN(Date.parse(asOf)))
      return NextResponse.json({ error: 'Podaj datę stanu konta' }, { status: 400 })
    const arrears = parseAmount(body.arrears) ?? 0
    const overpayment = parseAmount(body.overpayment) ?? 0
    if (arrears > 1e10 || overpayment > 1e10)
      return NextResponse.json({ error: 'Nieprawidłowa kwota' }, { status: 400 })
    const { data, error } = await supabase
      .from('zus_balances')
      .insert({
        company_id: companyId,
        as_of: asOf,
        arrears,
        overpayment,
        source: body.source === 'file' ? 'file' : 'manual',
        file_name: body.file_name ? String(body.file_name).slice(0, 200) : null,
        note: body.note ? String(body.note).slice(0, 300) : null,
        created_by: u.user.id,
      })
      .select('id')
      .single()
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true, id: data.id })
  }

  if (body.action === 'balance_delete') {
    const { error } = await supabase
      .from('zus_balances')
      .delete()
      .eq('id', String(body.id ?? ''))
      .eq('company_id', companyId)
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }

  return apiError(400, 'unknown_action')
}
