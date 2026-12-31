import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { citAdvanceFromBooks } from '@/lib/gl/cit-server'
import { computeMonthState, parseMonth } from '@/lib/closing/state'
import { closeMonth, reopenMonth, checkClosedMonths } from '@/lib/closing/check'
import { closingStepsFor } from '@/lib/closing/steps-server'
import { CLOSE_REASON_MIN, closingBlockers } from '@/lib/closing/steps-core'
import { buildKpirBook } from '@/lib/kpir/book'
import { RYCZALT_RELATED_FROM_YEAR } from '@/lib/ryczalt/pkt4'
import { loadTaxFormYears } from '@/lib/tax-form-years/server'
import { formForYear, type TaxFormYear } from '@/lib/tax-form-years/core'
import { fpFsConfirmed } from '@/lib/legal/confirmations'
import { computePitYear, pitFormOf } from '@/lib/kpir/settlement'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { withEffectiveDue } from '@/lib/tax/due-dates'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/**
 * GET /api/closing?company_id&month=YYYY-MM
 * Rozliczenie miesiąca firmy: wynik (VAT, przychód, koszty, dochód), dokumenty, stan zamknięcia i zmiany po zamknięciu.
 * GET /api/closing?company_id&list=1 — lista zamkniętych miesięcy (Archiwum).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const month = sp.get('month') ?? ''
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  // ?list=1 — zamknięte (i ponownie otwarte) miesiące firmy do Archiwum
  if (sp.get('list') === '1') {
    const { data, error } = await supabase
      .from('month_closings')
      .select('id, month, status, closed_at, closed_by, reopened_at, snapshot, current_totals')
      .eq('company_id', companyId!)
      .order('month', { ascending: false })
      .limit(240)
    if (error) return NextResponse.json({ closings: [], ready: false })
    const ids = [...new Set((data ?? []).map(r => r.closed_by).filter(Boolean))] as string[]
    const { data: users } = ids.length
      ? await supabase.from('users').select('id, name, email').in('id', ids)
      : { data: [] }
    const who = new Map(
      (users ?? []).map((u: { id: string; name: string | null; email: string | null }) => [
        u.id,
        u.name || u.email || '',
      ]),
    )
    return NextResponse.json({
      ready: true,
      closings: (data ?? []).map(r => ({ ...r, closed_by_name: r.closed_by ? (who.get(r.closed_by) ?? null) : null })),
    })
  }
  if (!parseMonth(month)) return apiError(400, 'invalid_month')
  try {
    const [state, { data: closing }, { data: changes }, { data: company }, { data: obligations }] = await Promise.all([
      computeMonthState(companyId!, month),
      supabase
        .from('month_closings')
        .select('id, status, closed_at, closed_by, reopened_at, reopened_by, snapshot, current_totals, last_check_at')
        .eq('company_id', companyId!)
        .eq('month', month)
        .maybeSingle(),
      supabase
        .from('month_closing_changes')
        .select('*')
        .eq('company_id', companyId!)
        .eq('month', month)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('companies')
        .select('id, name, nip, tax_form, legal_form, ryczalt_rate, vat_payer')
        .eq('id', companyId!)
        .maybeSingle(),
      supabase
        .from('tax_obligations')
        .select('id, tax_type, amount, due_date, status, sent_at')
        .eq('company_id', companyId!)
        .eq('month', month),
    ])
    // Dokładna zaliczka PIT z księgi (KPiR / ewidencji) dla JDG i spółek osobowych
    let pitAdvance: {
      advance: number
      social: number
      health: number
      period: string
      ready: boolean
      revenueToDate: number
    } | null = null
    if (pitFormOf(company?.tax_form)) {
      try {
        const [y, m] = month.split('-').map(Number)
        const book = await buildKpirBook(companyId!, y)
        const pit = computePitYear(book)
        const period = pit.periods.find(p => p.month === m)
        const mv = pit.months[m - 1]
        pitAdvance = {
          advance: period?.advance ?? 0,
          social: mv?.social ?? 0,
          health: mv?.health ?? 0,
          period: period
            ? book.settings.settlement_period === 'quarterly'
              ? 'kwartał'
              : 'miesiąc'
            : 'brak zaliczki w tym miesiącu (kwartalnie)',
          ready: book.ready,
          // Przychód od początku roku do końca tego miesiąca (próg składki zdrowotnej na ryczałcie)
          revenueToDate:
            Math.round(
              pit.months.slice(0, m).reduce((a, x) => a + (Number(x.revenue) || 0) - (Number(x.socialDeduct) || 0), 0) *
                100,
            ) / 100,
        }
      } catch {
        pitAdvance = null
      }
    }
    // Spółka z CIT: zaliczka z zaksięgowanych dowodów; null = miesiąc nie jest zaksięgowany, kwotę wpisuje księgowa
    const citAdvance =
      state.rule.taxType === 'CIT' && state.rule.base === 'income'
        ? await citAdvanceFromBooks(companyId!, month).catch(() => null)
        : null
    const ids = [closing?.closed_by, closing?.reopened_by].filter(Boolean) as string[]
    const { data: users } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] }
    const nameOf = (id?: string | null) => (users ?? []).find(u => u.id === id)?.name ?? null
    return NextResponse.json(
      {
        company,
        month,
        totals: state.totals,
        rule: state.rule,
        warnings: state.warnings,
        items: Object.entries(state.items).map(([key, it]) => ({ key, ...it })),
        closing: closing
          ? { ...closing, closed_by_name: nameOf(closing.closed_by), reopened_by_name: nameOf(closing.reopened_by) }
          : null,
        changes: changes ?? [],
        obligations: withEffectiveDue(obligations),
        canClose: isAccountantFor(g.access),
        pitAdvance,
        citAdvance,
        fpFsConfirmed: await fpFsConfirmed(supabase, Number(month.slice(0, 4))),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** Czy firma jest na ryczałcie w danym roku (historia formy „od roku”, a bez niej – forma z danych firmy). */
async function isRyczaltInYear(companyId: string, year: number): Promise<boolean> {
  const { rows } = await loadTaxFormYears(companyId).catch(() => ({ rows: [] as TaxFormYear[] }))
  const f = formForYear(rows, year)
  if (f) return f.tax_form === 'ryczalt'
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('tax_form')
    .eq('id', companyId)
    .maybeSingle()
  return (data as { tax_form?: string } | null)?.tax_form === 'ryczalt'
}

/**
 * POST { company_id, month, action: 'close' | 'reopen' | 'check' | 'ack', change_ids? }
 * Zamknięcie i ponowne otwarcie miesiąca robi księgowa. Zamknięcie mimo braków: 409 `needs_reason` z listą,
 * potem to samo z `exception_reason` (powód zapisuje się przy wyniku miesiąca).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const month: string = body.month ?? ''
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access))
    return NextResponse.json({ error: 'Miesiąc zamyka i otwiera księgowa' }, { status: 403 })
  if (!parseMonth(month)) return apiError(400, 'invalid_month')
  const userId = g.access.user.id
  const supabase = createServiceRoleClient()
  try {
    switch (body.action) {
      case 'close': {
        // ryczałt od 2027 r.: nierozstrzygnięte stawki (brak klasyfikacji, decyzja księgowej) wstrzymują zamknięcie;
        // księgowanie i podgląd działają dalej
        const pm = parseMonth(month)!
        if (pm.year >= RYCZALT_RELATED_FROM_YEAR && (await isRyczaltInYear(companyId!, pm.year))) {
          const book = await buildKpirBook(companyId!, pm.year)
          const open = (book.ryczalt?.blockers ?? []).filter(b => b.date.slice(0, 7) <= month)
          if (open.length)
            return NextResponse.json(
              {
                error: `Miesiąca nie można zamknąć: ${open.length === 1 ? open[0].text : `${open.length} sprawy ryczałtu czekają na decyzję albo uzupełnienie (Księgi → PIT)`}`,
                blockers: open,
              },
              { status: 409 },
            )
        }
        // Niesprawdzone zdjęcia, niezaksięgowane faktury, bank bez pokrycia albo dane, których nie udało się
        // wczytać: zamknięcie tylko jako wyjątek z powodem (UX-07)
        const { steps } = await closingStepsFor(companyId!, month, g.access)
        const blockers = closingBlockers(steps).map(({ key, label, detail }) => ({ key, label, detail }))
        const reason = String(body.exception_reason ?? '')
          .trim()
          .slice(0, 500)
        if (blockers.length && reason.length < CLOSE_REASON_MIN)
          return NextResponse.json(
            {
              error: 'Nie wszystkie kroki są zrobione. Dokończ je albo podaj powód zamknięcia.',
              needs_reason: true,
              blockers,
            },
            { status: 409 },
          )
        // zapis wyniku i status na liście miesięcy w jednej transakcji (misk_close_month)
        const exception = blockers.length ? { reason, blockers, at: new Date().toISOString() } : null
        const r = await closeMonth(companyId!, month, userId, exception)
        return NextResponse.json({ ok: true, totals: r.state.totals })
      }
      case 'reopen': {
        const r = await reopenMonth(companyId!, month, userId)
        if (!r) return NextResponse.json({ error: 'Ten miesiąc nie był zamknięty' }, { status: 404 })
        return NextResponse.json({ ok: true })
      }
      case 'check': {
        const r = await checkClosedMonths({ companyId: companyId!, deadline: Date.now() + 40_000 })
        return NextResponse.json({ ok: true, ...r })
      }
      case 'ack': {
        const ids: string[] = Array.isArray(body.change_ids) ? body.change_ids.map(String).slice(0, 500) : []
        let q = supabase
          .from('month_closing_changes')
          .update({ acknowledged_at: new Date().toISOString(), acknowledged_by: userId })
          .eq('company_id', companyId!)
          .eq('month', month)
          .is('acknowledged_at', null)
        if (ids.length) q = q.in('id', ids)
        const { error } = await q
        if (error) throw new Error(error.message)
        return NextResponse.json({ ok: true })
      }
      default:
        return apiError(400, 'unknown_operation')
    }
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
